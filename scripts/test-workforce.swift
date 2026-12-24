// Tests for the Workforce engine (docs/WORKFORCE-SPEC.md, section 10): schedules, the org chart,
// the team file, iCloud merge, the model wire formats, the MCP client and the agent run loop,
// against a scripted network. Nothing here calls a real provider.
// Run: xcrun swiftc -D DEBUG -parse-as-library PlannerApp/Workforce/Workforce{JSON,Models,Schedule,Providers,MCP,Store,Engine}.swift scripts/test-workforce.swift -o /tmp/lahlah-workforce-tests && /tmp/lahlah-workforce-tests   (prints "OK: N checks passed")
import Foundation

/// A network that answers from a script and remembers what it was sent.
final class FakeHTTP: WFHTTP, @unchecked Sendable {
    struct Answer {
        var status = 200
        var headers: [String: String] = ["Content-Type": "application/json"]
        var body: String
    }

    var requests: [URLRequest] = []
    var handler: (URLRequest, Int) -> Answer = { _, _ in Answer(body: "{}") }

    func send(_ request: URLRequest) async throws -> (Data, HTTPURLResponse) {
        let index = requests.count
        requests.append(request)
        let answer = handler(request, index)
        let response = HTTPURLResponse(url: request.url!, statusCode: answer.status, httpVersion: "HTTP/1.1", headerFields: answer.headers)!
        return (Data(answer.body.utf8), response)
    }

    func body(_ index: Int) -> JSONValue { (try? JSONValue.parse(requests[index].httpBody ?? Data())) ?? .null }
}

@MainActor
final class FakePlanner: WFPlannerBridge {
    var added: [String] = []
    func list(days: Int) -> String { "{\"todos\":[],\"days\":\(days)}" }
    func add(title: String, isAppointment: Bool, date: Date?) throws -> String {
        added.append(title)
        return "Added \(isAppointment ? "appointment" : "to-do") \"\(title)\"."
    }
}

@main
struct WorkforceTests {
    nonisolated(unsafe) static var failures = 0
    nonisolated(unsafe) static var checks = 0

    static func check(_ condition: Bool, _ message: String) {
        checks += 1
        if !condition { failures += 1; print("FAIL: \(message)") }
    }

    static func equal<T: Equatable>(_ a: T, _ b: T, _ message: String) {
        checks += 1
        if a != b { failures += 1; print("FAIL: \(message)\n   got      \(a)\n   expected \(b)") }
    }

    static var singapore: Calendar {
        var calendar = Calendar(identifier: .gregorian)
        calendar.timeZone = TimeZone(identifier: "Asia/Singapore")!
        return calendar
    }

    static func at(_ text: String) -> Date { WFTime.date(text)! }

    @MainActor
    static func makeStore(_ secrets: [String: String] = ["provider.openai": "sk-test-SECRETKEY", "provider.anthropic": "sk-ant-SECRETKEY"]) -> WorkforceStore {
        let directory = FileManager.default.temporaryDirectory.appendingPathComponent("wf-test-" + UUID().uuidString)
        let suite = "wf-test-" + UUID().uuidString
        let store = WorkforceStore(directory: directory, secrets: WFMemorySecrets(secrets), defaults: UserDefaults(suiteName: suite)!)
        store.settings.consented = true
        store.settings.runsAgentsHere = true
        store.createStarterTeam()
        // The scripted provider speaks the OpenAI format unless a test says otherwise.
        store.update { doc in
            for index in doc.members.indices { doc.members[index].model = { var m = WFModelRef(); m.provider = "openai"; m.model = "test-model"; return m }() }
        }
        return store
    }

    static func chat(_ content: String) -> FakeHTTP.Answer {
        FakeHTTP.Answer(body: (["choices": [["message": ["role": "assistant", "content": .string(content)]]]] as JSONValue).text())
    }

    static func toolCall(_ name: String, _ arguments: JSONValue, extra: [String: JSONValue] = [:]) -> FakeHTTP.Answer {
        var message: [String: JSONValue] = [
            "role": "assistant", "content": .null,
            "tool_calls": [["id": "call_1", "type": "function", "function": ["name": .string(name), "arguments": .string(arguments.text())]]],
        ]
        for (key, value) in extra { message[key] = value }
        return FakeHTTP.Answer(body: (["choices": [["message": .object(message)]]] as JSONValue).text())
    }

    @MainActor
    static func main() async {
        schedules()
        orgChart()
        teamFile()
        merge()
        mcpNames()
        hmac()
        await engineHub()
        await engineUnknownName()
        await engineStepLimit()
        await engineBoard()
        await engineDispatcher()
        await engineErrors()
        await engineAnthropic()
        await engineA2AAndSchedules()
        await mcpClient()
        print(failures == 0 ? "OK: \(checks) checks passed" : "\(failures) of \(checks) checks FAILED")
        exit(failures == 0 ? 0 : 1)
    }

    // MARK: Schedules

    static func schedules() {
        let calendar = singapore
        var daily = WFSchedule()
        daily.kind = .daily
        daily.time = "07:00"
        equal(WFScheduleMath.nextRun(daily, after: at("2026-12-24T06:59:00+08:00"), calendar: calendar), at("2026-12-24T07:00:00+08:00"), "daily, a minute before")
        equal(WFScheduleMath.nextRun(daily, after: at("2026-12-24T07:00:00+08:00"), calendar: calendar), at("2026-12-25T07:00:00+08:00"), "daily, strictly after")

        var weekly = WFSchedule()
        weekly.kind = .weekly
        weekly.time = "09:30"
        weekly.weekdays = [1, 3]
        equal(WFScheduleMath.nextRun(weekly, after: at("2026-12-24T10:00:00+08:00"), calendar: calendar), at("2026-12-28T09:30:00+08:00"), "weekly Mon/Wed after a Thursday")

        var cron = WFSchedule()
        cron.kind = .cron
        cron.cron = "*/15 9-17 * * 1-5"
        equal(WFScheduleMath.nextRun(cron, after: at("2026-12-25T17:45:00+08:00"), calendar: calendar), at("2026-12-28T09:00:00+08:00"), "cron working hours after Friday's last slot")
        cron.cron = "0 0 1 * 0"
        equal(WFScheduleMath.nextRun(cron, after: at("2026-12-24T00:00:00+08:00"), calendar: calendar), at("2026-12-27T00:00:00+08:00"), "cron day-of-month OR day-of-week")
        check(WFCron("61 * * * *") == nil, "cron minute 61 is rejected")
        check(WFCron("* * *") == nil, "cron with three fields is rejected")
        check(WFCron("0 9 * * 7")?.weekdays == [0], "cron 7 is Sunday")

        var interval = WFSchedule()
        interval.kind = .interval
        interval.everyMinutes = 60
        interval.lastRunAt = at("2026-12-24T01:00:00Z")
        equal(WFScheduleMath.nextRun(interval, after: at("2026-12-24T01:10:00Z"), calendar: calendar), at("2026-12-24T02:00:00Z"), "interval from the last run")

        // Missed while the app was closed: due once, and not again after it fires.
        daily.lastRunAt = at("2026-12-20T07:00:00+08:00")
        check(WFScheduleMath.isDue(daily, firstSeen: at("2026-12-01T00:00:00Z"), now: at("2026-12-24T12:00:00+08:00"), calendar: calendar), "a missed daily run is due")
        daily.lastRunAt = at("2026-12-24T12:00:00+08:00")
        check(!WFScheduleMath.isDue(daily, firstSeen: at("2026-12-01T00:00:00Z"), now: at("2026-12-24T12:00:30+08:00"), calendar: calendar), "and fires once, not once per miss")
    }

    // MARK: Org chart

    static func orgChart() {
        var doc = WorkforceDoc.starter()
        let you = doc.members[0], atlas = doc.members[1], nova = doc.members[2]
        check(doc.wouldLoop(memberId: atlas.id, managerId: nova.id), "a manager cannot report to its own report")
        check(doc.wouldLoop(memberId: atlas.id, managerId: atlas.id), "a member cannot report to itself")
        check(!doc.wouldLoop(memberId: nova.id, managerId: you.id), "moving up the chart is allowed")
        equal(doc.coordinator?.name, "Atlas", "the coordinator is the chosen one")
        doc.coordinatorId = nil
        equal(doc.coordinator?.name, "Atlas", "with none chosen, the top agent leads (a human owner above it does not count)")
        var card = WFCard()
        card.assigneeId = atlas.id
        doc.cards = [card]
        doc.removeMember(atlas.id)
        check(doc.members.filter { $0.name == "Nova" || $0.name == "Quill" }.allSatisfy { $0.managerId == you.id }, "deleting a middle manager moves its reports up")
        check(doc.cards[0].assigneeId == nil, "and its cards lose their assignee")
    }

    // MARK: Team file

    static func teamFile() {
        let starter = WorkforceDoc.starter()
        var json = starter.json
        json["futureField"] = ["a": 1]
        var members = json["members"].arrayValue!
        members[1]["futureMemberField"] = "kept"
        json["members"] = .array(members)
        let read = try? WorkforceDoc(json: json)
        check(read != nil, "a file with unknown fields is read")
        equal(read?.json["futureField"], ["a": 1], "an unknown top-level field is written back")
        equal(read?.json["members"].arrayValue?[1]["futureMemberField"], "kept", "an unknown member field is written back")
        equal(read?.members.map(\.name), ["You", "Atlas", "Nova", "Quill"], "members survive a round trip")

        func rejects(_ change: (inout JSONValue) -> Void, _ expected: (WFImportError) -> Bool, _ message: String) {
            var bad = starter.json
            change(&bad)
            do { _ = try WorkforceDoc(json: bad); check(false, message) }
            catch let error as WFImportError { check(expected(error), message + " (got \(error))") }
            catch { check(false, message) }
        }
        rejects({ $0["schema"] = "something/2" }, { if case .wrongSchema = $0 { return true } else { return false } }, "the wrong schema is rejected")
        rejects({ json in
            var members = json["members"].arrayValue!
            members[2]["id"] = members[1]["id"]
            json["members"] = .array(members)
        }, { if case .duplicateID = $0 { return true } else { return false } }, "a duplicate id is rejected")
        rejects({ json in
            var members = json["members"].arrayValue!
            members[1]["managerId"] = members[2]["id"]
            json["members"] = .array(members)
        }, { if case .managerCycle = $0 { return true } else { return false } }, "a manager cycle is rejected")
        check((try? WorkforceDoc(data: Data("not json".utf8))) == nil, "a file that is not JSON is rejected")
        equal(JSONValue.number(60).text(), "60", "whole numbers are written without a decimal point")
    }

    // MARK: iCloud merge

    static func merge() {
        let base = WorkforceDoc.starter(now: at("2026-12-01T00:00:00Z"))
        var mine = WFSyncState(doc: base)
        var theirs = WFSyncState(doc: base)
        mine.doc.members[2].role = "Analyst"
        mine.doc.members[2].updatedAt = at("2026-12-02T00:00:00Z")
        theirs.doc.members[3].role = "Editor"
        theirs.doc.members[3].updatedAt = at("2026-12-03T00:00:00Z")
        var extra = WFMember()
        extra.name = "Echo"
        extra.updatedAt = at("2026-12-03T00:00:00Z")
        theirs.doc.members.append(extra)
        theirs.doc.mode = .kanban
        theirs.metaAt = at("2026-12-03T00:00:00Z")
        let merged = WFSyncState.merge(mine, theirs)
        equal(merged.doc.members.map(\.role), ["Owner", "Coordinator", "Analyst", "Editor", ""], "each device's newer edit is kept")
        equal(merged.doc.mode, .kanban, "team settings follow the newer copy")
        equal(WFSyncState.merge(theirs, mine).doc.members.map(\.role).sorted(), merged.doc.members.map(\.role).sorted(), "merging is the same in either direction")

        // A deletion beats an older edit, and is not undone by a stale copy.
        var deleting = WFSyncState(doc: base)
        let quill = base.members[3].id
        deleting.doc.removeMember(quill)
        deleting.deleted[quill] = at("2026-12-05T00:00:00Z")
        check(!WFSyncState.merge(deleting, theirs).doc.members.contains { $0.id == quill }, "a deleted member stays deleted")
        check(!WFSyncState.merge(theirs, deleting).doc.members.contains { $0.id == quill }, "whichever side merges")

        // Two valid edits that together make a loop are broken, not kept.
        var a = WFSyncState(doc: base), b = WFSyncState(doc: base)
        let nova = base.members[2].id
        a.doc.members[2].managerId = quill
        a.doc.members[2].updatedAt = at("2026-12-06T00:00:00Z")
        b.doc.members[3].managerId = nova
        b.doc.members[3].updatedAt = at("2026-12-06T00:00:00Z")
        check((try? WFSyncState.merge(a, b).doc.validate()) != nil, "a loop made by two devices is broken")

        let state = WFSyncState(data: merged.data())
        equal(state?.doc.members.count, 5, "the shared copy reads back")
        equal(state?.metaAt, merged.metaAt, "with its settings time")
    }

    static func mcpNames() {
        equal(WFConnector.toolName(connector: "My  Notion!", tool: "search"), "my_notion__search", "MCP tool name")
        equal(WFConnector.toolName(connector: String(repeating: "a", count: 80), tool: "x").count, 64, "a long name is cut to 64 characters")
        check(WFWebhook.isAllowedURL("https://example.com/hook") && WFWebhook.isAllowedURL("http://127.0.0.1:9/x") && !WFWebhook.isAllowedURL("http://example.com"), "webhooks go to https or this machine only")
    }

    // MARK: HMAC, checked against openssl

    static func hmac() {
        let body = Data("{\"a\":1}".utf8)
        let process = Process()
        process.executableURL = URL(fileURLWithPath: "/usr/bin/openssl")
        process.arguments = ["dgst", "-sha256", "-hmac", "s3cret"]
        let input = Pipe(), output = Pipe()
        process.standardInput = input
        process.standardOutput = output
        try? process.run()
        input.fileHandleForWriting.write(body)
        input.fileHandleForWriting.closeFile()
        process.waitUntilExit()
        let text = String(decoding: output.fileHandleForReading.readDataToEndOfFile(), as: UTF8.self)
        let hex = text.split(whereSeparator: { $0 == " " || $0 == "\n" }).last.map(String.init) ?? ""
        check(hex.count == 64, "openssl gave a digest")
        equal(WFWebhookSigner.signature(body: body, secret: "s3cret"), "sha256=" + hex, "webhook signature matches openssl")
    }

    // MARK: Engine

    @MainActor
    static func engineHub() async {
        let store = makeStore()
        let http = FakeHTTP()
        let engine = WorkforceEngine(store: store, http: http)
        http.handler = { _, index in
            switch index {
            case 0: return toolCall("delegate_task", ["to": "nova", "task": "Find the answer"], extra: ["reasoning_content": "thinking it over"])
            case 1: return chat("The answer is 42.")
            default: return chat("Final: 42.")
            }
        }
        let atlas = store.doc.coordinator!
        let run = await engine.run(atlas, input: "What is the answer?", origin: "task")
        equal(run.status, .succeeded, "(a) the hub run succeeds")
        equal(run.output, "Final: 42.", "(a) with the coordinator's answer")
        equal(http.requests.count, 3, "(a) three model calls: coordinator, report, coordinator")
        let first = http.body(0)
        equal(http.requests[0].url?.absoluteString, "https://api.openai.com/v1/chat/completions", "the OpenAI endpoint")
        equal(http.requests[0].value(forHTTPHeaderField: "Authorization"), "Bearer sk-test-SECRETKEY", "the key goes in the header")
        check(first["temperature"].isNull && first["max_tokens"].isNull && first["tool_choice"].isNull, "no sampling or tool_choice fields are sent")
        let system = first["messages"].arrayValue?[0]["content"].stringValue ?? ""
        check(system.hasPrefix("You are Atlas, Coordinator."), "the prompt opens with name and role: \(system.prefix(60))")
        check(system.contains("You report to You (Owner)."), "the prompt says who the agent reports to")
        check(system.contains("Your direct reports: Nova (Researcher), Quill (Writer)"), "and lists its reports")
        check(system.contains("Work as the hub."), "and has the hub text")
        let toolNames = (first["tools"].arrayValue ?? []).compactMap { $0["function"]["name"].stringValue }
        equal(toolNames, ["delegate_task", "board_list", "board_add", "board_update"], "hub tools (no planner without a planner)")
        let novaSystem = http.body(1)["messages"].arrayValue?[0]["content"].stringValue ?? ""
        check(novaSystem.hasPrefix("You are Nova, Researcher.") && novaSystem.contains("You cannot contact other team members."), "the report runs as itself, with no hand-off")
        equal(http.body(1)["messages"].arrayValue?[1]["content"], "Find the answer", "the report gets the task")
        let third = http.body(2)["messages"].arrayValue ?? []
        equal(third.count, 4, "system, user, assistant, tool")
        equal(third[2]["reasoning_content"], "thinking it over", "(g) reasoning_content goes back unchanged")
        equal(third[2]["tool_calls"].arrayValue?.count, 1, "(g) with its tool calls")
        equal(third[3], ["role": "tool", "tool_call_id": "call_1", "content": "The answer is 42."], "the report's answer comes back as the tool result")
        let children = store.children(of: run.id)
        equal(children.map(\.memberName), ["Nova"], "the hand-off is recorded as a child run")
        equal(children.first?.origin, "delegate", "with origin delegate")
        check(store.run(run.id)?.steps.contains { $0.kind == .handoff && $0.title == "Asked Nova" } ?? false, "and as a step on the parent")

        // A provider that refuses reasoning_content gets the message again without it, once.
        let http2 = FakeHTTP()
        let engine2 = WorkforceEngine(store: store, http: http2)
        http2.handler = { _, index in
            switch index {
            case 0: return toolCall("board_list", [:], extra: ["reasoning_content": "hmm"])
            case 1: return FakeHTTP.Answer(status: 400, body: "{\"error\":{\"message\":\"unknown field reasoning_content\"}}")
            default: return chat("Done.")
            }
        }
        let retry = await engine2.run(atlas, input: "List", origin: "chat")
        equal(retry.status, .succeeded, "a 400 about reasoning_content is retried")
        check(http2.body(2)["messages"].arrayValue?[2]["reasoning_content"].isNull ?? false, "without the field")
    }

    @MainActor
    static func engineUnknownName() async {
        let store = makeStore()
        let http = FakeHTTP()
        let engine = WorkforceEngine(store: store, http: http)
        http.handler = { _, index in index == 0 ? toolCall("delegate_task", ["to": "Zed", "task": "Do it"]) : chat("I did it myself.") }
        let run = await engine.run(store.doc.coordinator!, input: "Go", origin: "task")
        equal(run.status, .succeeded, "(b) the run still succeeds")
        equal(http.body(1)["messages"].arrayValue?.last?["content"], "No member called \"Zed\". You can reach: Nova, Quill.", "(b) the unknown name is explained")

        // A human report gets a card instead of a run.
        var sam = WFMember()
        sam.kind = .human
        sam.name = "Sam"
        sam.role = "Designer"
        sam.managerId = store.doc.coordinator!.id
        try? store.save(sam)
        let http2 = FakeHTTP()
        let engine2 = WorkforceEngine(store: store, http: http2)
        http2.handler = { _, index in index == 0 ? toolCall("delegate_task", ["to": "sam", "task": "Draw the logo"]) : chat("Asked Sam.") }
        _ = await engine2.run(store.doc.coordinator!, input: "Logo", origin: "task")
        let card = store.doc.cards.first { $0.assigneeId == sam.id }
        equal(card?.status, .todo, "a human gets a to-do card")
        equal(http2.body(1)["messages"].arrayValue?.last?["content"].stringValue, "Asked Sam. They will answer on the board (card \(card?.id8 ?? "")).", "and the agent is told so")
        check((http2.body(0)["messages"].arrayValue?[0]["content"].stringValue ?? "").contains("Sam [human] (Designer)"), "humans are marked in the prompt")
    }

    @MainActor
    static func engineStepLimit() async {
        let store = makeStore()
        let http = FakeHTTP()
        let engine = WorkforceEngine(store: store, http: http)
        http.handler = { _, _ in toolCall("board_list", [:]) }
        let run = await engine.run(store.doc.coordinator!, input: "Loop", origin: "task")
        equal(http.requests.count, 12, "(c) a 13th model call is never made")
        check(run.status == .succeeded && run.output.hasSuffix("(stopped after 12 steps)"), "(c) and the run says where it stopped: \(run.output)")

        // Depth: a hand-off at depth 3 is refused.
        store.setMeta { $0.mode = .a2a }
        let http2 = FakeHTTP()
        let engine2 = WorkforceEngine(store: store, http: http2)
        http2.handler = { request, _ in
            let body = (try? JSONValue.parse(request.httpBody ?? Data())) ?? .null
            let messages = body["messages"].arrayValue ?? []
            if messages.last?["role"] == "tool" { return chat("ok: " + (messages.last?["content"].stringValue ?? "")) }
            let me = messages.first?["content"].stringValue ?? ""
            return toolCall("send_message", ["to": me.hasPrefix("You are Atlas") ? "Nova" : "Atlas", "message": "ping"])
        }
        let deep = await engine2.run(store.doc.coordinator!, input: "Start", origin: "task")
        check(deep.output.contains("Too many hand-offs in a row. Answer with what you have."), "a hand-off at depth 3 is refused: \(deep.output)")
        equal(store.runs.filter { $0.parentRunId != nil && $0.startedAt >= deep.startedAt }.count, 3, "three levels of hand-off ran")
    }

    @MainActor
    static func engineBoard() async {
        let store = makeStore()
        var card = WFCard()
        card.title = "Write the brief"
        card.status = .review
        store.save(card)
        let planner = FakePlanner()
        let http = FakeHTTP()
        let engine = WorkforceEngine(store: store, http: http)
        engine.planner = planner
        http.handler = { _, index in
            switch index {
            case 0: return toolCall("board_update", ["card": .string(card.id8), "status": "done"])
            case 1: return toolCall("board_update", ["card": .string(card.id8), "status": "blocked", "comment": "Waiting for the price list"])
            case 2: return toolCall("board_add", ["title": "Get the price list", "assignee": "quill"])
            case 3: return toolCall("planner_add", ["title": "Call the printer", "kind": "appointment"])
            case 4: return toolCall("planner_add", ["title": "Call the printer", "kind": "appointment", "date": "2026-12-28 10:00"])
            case 5: return FakeHTTP.Answer(body: "{\"choices\":[{\"message\":{\"role\":\"assistant\",\"content\":null,\"tool_calls\":[{\"id\":\"call_1\",\"type\":\"function\",\"function\":{\"name\":\"board_list\",\"arguments\":\"{not json\"}}]}}]}")
            default: return chat("Done.")
            }
        }
        let run = await engine.run(store.doc.coordinator!, input: "Update the board", origin: "chat")
        equal(run.status, .succeeded, "the board run succeeds")
        func result(_ index: Int) -> String { http.body(index)["messages"].arrayValue?.last?["content"].stringValue ?? "" }
        check(result(1).contains("Only a person can mark a card done"), "(d) done is refused when a human approves: \(result(1))")
        let updated = store.doc.cards.first { $0.id == card.id }
        equal(updated?.status, .blocked, "the allowed status change is made")
        equal(updated?.comments.last?.text, "Waiting for the price list", "with its comment")
        let added = store.doc.cards.first { $0.title == "Get the price list" }
        check(added?.status == .todo && added?.assigneeId == store.doc.members.first { $0.name == "Quill" }?.id, "board_add with an assignee queues the card")
        check(result(4).contains("An appointment needs a date"), "an appointment without a date is refused")
        equal(planner.added, ["Call the printer"], "planner_add reaches the planner")
        check(result(6).contains("not valid JSON"), "arguments that are not JSON come back as the tool's error")
        check((http.body(0)["tools"].arrayValue ?? []).contains { $0["function"]["name"] == "planner_list" }, "planner tools are offered when there is a planner")

        store.setMeta { $0.reviewBeforeDone = false }
        let http2 = FakeHTTP()
        let engine2 = WorkforceEngine(store: store, http: http2)
        http2.handler = { _, index in index == 0 ? toolCall("board_update", ["card": .string(card.id), "status": "done"]) : chat("Done.") }
        _ = await engine2.run(store.doc.coordinator!, input: "Close it", origin: "chat")
        equal(store.doc.cards.first { $0.id == card.id }?.status, .done, "done is allowed when no review is required")
    }

    @MainActor
    static func engineDispatcher() async {
        let store = makeStore()
        store.setMeta { $0.mode = .kanban }
        let nova = store.doc.members.first { $0.name == "Nova" }!
        let http = FakeHTTP()
        let engine = WorkforceEngine(store: store, http: http)
        engine.deviceName = "Test Mac"
        http.handler = { _, _ in chat("Here is the research.") }

        engine.submit("Research the market", to: nova.id)
        equal(store.doc.cards.first?.status, .todo, "a task for a chosen agent becomes a to-do card")
        let cardID = store.doc.cards[0].id
        let work = engine.tick()
        equal(store.doc.cards.first { $0.id == cardID }?.status, .running, "(e) the dispatcher starts the card")
        equal(store.doc.cards.first { $0.id == cardID }?.runningOn, "Test Mac", "(e) and says where it runs")
        for task in work { await task.value }
        let done = store.doc.cards.first { $0.id == cardID }
        equal(done?.status, .review, "(e) a finished card waits for review")
        equal(done?.result, "Here is the research.", "(e) with the agent's answer")
        check((http.body(0)["messages"].arrayValue?[1]["content"].stringValue ?? "").hasPrefix("Card \(done?.id8 ?? "x"): Research the market"), "the agent gets the card as text")
        check((http.body(0)["messages"].arrayValue?[0]["content"].stringValue ?? "").contains("Work happens on the team board."), "with the Kanban text")

        // Triage: the coordinator assigns the card, and it is queued.
        engine.submit("Write a launch post")
        let triageID = store.doc.cards.first { $0.status == .triage }!.id
        let http2 = FakeHTTP()
        let engine2 = WorkforceEngine(store: store, http: http2)
        http2.handler = { _, index in
            index == 0 ? toolCall("board_update", ["card": .string(String(triageID.prefix(8))), "assignee": "Quill"]) : chat("Assigned to Quill.")
        }
        for task in engine2.tick() { await task.value }
        let triaged = store.doc.cards.first { $0.id == triageID }
        check(triaged?.status == .todo && triaged?.assigneeId == store.doc.members.first { $0.name == "Quill" }?.id, "a triaged card with an assignee is queued: \(String(describing: triaged?.status))")

        // Triage that assigns no one needs a human.
        engine.submit("Something unclear")
        let unclearID = store.doc.cards.first { $0.status == .triage }!.id
        let http3 = FakeHTTP()
        let engine3 = WorkforceEngine(store: store, http: http3)
        http3.handler = { _, _ in chat("I am not sure.") }
        // The earlier card is still queued for Quill; let it run too.
        for task in engine3.tick() { await task.value }
        let unclear = store.doc.cards.first { $0.id == unclearID }
        equal(unclear?.status, .blocked, "a card no one was assigned to is blocked")
        equal(unclear?.comments.last?.text, "Needs a human: no one was assigned.", "with the reason")

        // A failed run blocks the card with the error.
        var failing = WFCard()
        failing.title = "Will fail"
        failing.assigneeId = nova.id
        store.save(failing)
        let http4 = FakeHTTP()
        let engine4 = WorkforceEngine(store: store, http: http4)
        http4.handler = { _, _ in FakeHTTP.Answer(status: 500, body: "{\"error\":{\"message\":\"overloaded\"}}") }
        for task in engine4.tick() { await task.value }
        let failed = store.doc.cards.first { $0.id == failing.id }
        equal(failed?.status, .blocked, "a failed run blocks its card")
        equal(failed?.comments.last?.text, "OpenAI 500: overloaded", "with the error as a comment")

        // A stale running card is queued again; nothing runs without consent.
        var stale = WFCard()
        stale.title = "Stale"
        stale.status = .running
        stale.assigneeId = nova.id
        store.save(stale)
        let engine5 = WorkforceEngine(store: store, http: FakeHTTP())
        engine5.now = { Date().addingTimeInterval(31 * 60) }
        store.settings.consented = false
        check(engine5.tick().isEmpty, "the dispatcher does nothing until the AI notice is agreed")
        store.settings.consented = true
        store.settings.runsAgentsHere = false
        check(engine5.tick().isEmpty, "or when this device does not run agents")
        store.settings.runsAgentsHere = true
        _ = engine5.dispatchBoard().map { $0.cancel() }
        check(store.doc.cards.first { $0.id == stale.id }?.comments.contains { $0.text == "Run timed out; queued again." } ?? false, "a card running for over 30 minutes is queued again")
    }

    @MainActor
    static func engineErrors() async {
        let store = makeStore()
        let http = FakeHTTP()
        let engine = WorkforceEngine(store: store, http: http)
        http.handler = { _, _ in FakeHTTP.Answer(status: 401, body: "{\"error\":{\"message\":\"Incorrect API key provided.\"}}") }
        let atlas = store.doc.coordinator!
        let run = await engine.run(atlas, input: "Hello", origin: "chat")
        equal(run.status, .failed, "(f) a 401 fails the run")
        equal(run.error, "OpenAI 401: Incorrect API key provided. Check the API key in Settings ▸ Model providers.", "(f) with the Settings hint")
        check(!run.error.contains("SECRETKEY"), "(f) and never the key")

        let bare = makeStore([:])
        let silent = FakeHTTP()
        let noKey = await WorkforceEngine(store: bare, http: silent).run(bare.doc.coordinator!, input: "Hello", origin: "chat")
        equal(noKey.error, "Add a OpenAI API key in Settings ▸ Model providers.", "no key fails before any request")
        equal(silent.requests.count, 0, "and nothing is sent")

        bare.settings.consented = false
        let unconsented = await WorkforceEngine(store: bare, http: silent).run(bare.doc.coordinator!, input: "Hello", origin: "chat")
        check(unconsented.status == .failed && unconsented.error.contains("agreement"), "no model call before the AI notice is agreed")

        // Outgoing webhook: signed, and a failure there does not fail the run.
        var member = atlas
        var hook = WFWebhook()
        hook.name = "Tell me"
        hook.url = "https://example.com/hook"
        var plain = WFWebhook()
        plain.name = "Insecure"
        plain.url = "http://example.com/hook"
        member.webhooks = [hook, plain]
        try? store.save(member)
        store.secrets.setSecret("s3cret", for: WFSecretKey.webhook(hook.id))
        let http2 = FakeHTTP()
        let engine2 = WorkforceEngine(store: store, http: http2)
        http2.handler = { request, _ in
            request.url?.host == "example.com" ? FakeHTTP.Answer(status: 500, body: "") : chat("Hi.")
        }
        let hooked = await engine2.run(store.doc.coordinator!, input: "Hello", origin: "chat")
        equal(hooked.status, .succeeded, "a webhook failure never fails the run")
        let sent = http2.requests.first { $0.url?.host == "example.com" }
        equal(http2.requests.filter { $0.url?.host == "example.com" }.count, 1, "only the https webhook is called")
        equal(sent?.value(forHTTPHeaderField: "X-LahLah-Signature"), WFWebhookSigner.signature(body: sent?.httpBody ?? Data(), secret: "s3cret"), "the webhook body is signed")
        let payload = (try? JSONValue.parse(sent?.httpBody ?? Data())) ?? .null
        check(payload["event"] == "run.succeeded" && payload["output"] == "Hi." && payload["agent"]["name"] == "Atlas" && payload["runId"].stringValue == hooked.id, "with the run in the payload")
        equal(store.run(hooked.id)?.steps.filter { $0.title == "Webhook" }.count, 2, "both webhook problems are noted on the run")

        // Incoming webhooks need the right id and secret.
        var incoming = WFWebhook()
        incoming.direction = .in
        incoming.prompt = "Handle this order."
        member.webhooks = [incoming]
        try? store.save(member)
        check(engine.incomingWebhook(id: incoming.id, bearer: "") == nil, "an incoming webhook with no secret is refused")
        store.secrets.setSecret("open-sesame", for: WFSecretKey.webhook(incoming.id))
        check(engine.incomingWebhook(id: incoming.id, bearer: "wrong") == nil, "a wrong secret is refused")
        check(engine.incomingWebhook(id: incoming.id, bearer: "open-sesame")?.member.name == "Atlas", "the right secret finds the agent")
    }

    @MainActor
    static func engineAnthropic() async {
        let store = makeStore()
        store.update { doc in
            for index in doc.members.indices {
                var model = WFModelRef()
                model.effort = doc.members[index].name == "Atlas" ? "high" : ""
                doc.members[index].model = model
            }
        }
        let http = FakeHTTP()
        let engine = WorkforceEngine(store: store, http: http)
        let content: JSONValue = [
            ["type": "thinking", "thinking": "", "signature": "sig"],
            ["type": "text", "text": "Checking the board."],
            ["type": "tool_use", "id": "toolu_1", "name": "board_list", "input": [:]],
        ]
        http.handler = { _, index in
            index == 0
                ? FakeHTTP.Answer(body: (["stop_reason": "tool_use", "content": content] as JSONValue).text())
                : FakeHTTP.Answer(body: "{\"stop_reason\":\"end_turn\",\"content\":[{\"type\":\"text\",\"text\":\"The board is empty.\"},{\"type\":\"text\",\"text\":\"Nothing to do.\"}]}")
        }
        let run = await engine.run(store.doc.coordinator!, input: "Check", origin: "chat")
        equal(run.output, "The board is empty.\n\nNothing to do.", "Claude's text blocks are joined with blank lines")
        let request = http.requests[0]
        equal(request.url?.absoluteString, "https://api.anthropic.com/v1/messages", "the Claude endpoint")
        equal(request.value(forHTTPHeaderField: "x-api-key"), "sk-ant-SECRETKEY", "x-api-key")
        equal(request.value(forHTTPHeaderField: "anthropic-version"), "2026-10-21", "anthropic-version")
        equal(request.value(forHTTPHeaderField: "anthropic-beta"), "server-side-fallback-2026-07-01", "the fallback beta header")
        let body = http.body(0)
        equal(body["model"], "claude-opus-5-6", "the default Claude model")
        equal(body["max_tokens"], 16000, "max_tokens")
        equal(body["fallbacks"], "default", "fallbacks")
        equal(body["output_config"], ["effort": "high"], "effort goes in output_config")
        check(body["temperature"].isNull && body["top_p"].isNull && body["thinking"].isNull && body["tool_choice"].isNull, "no sampling, thinking or tool_choice fields")
        check(body["tools"].arrayValue?.first?["input_schema"]["type"] == "object", "tools carry input_schema")
        let second = http.body(1)["messages"].arrayValue ?? []
        equal(second.count, 3, "user, assistant, user")
        equal(second[1], ["role": "assistant", "content": content], "the content array goes back unchanged, thinking included")
        equal(second[2]["content"].arrayValue?.count, 1, "one user message with the tool results")
        check(second[2]["content"].arrayValue?[0]["type"] == "tool_result" && second[2]["content"].arrayValue?[0]["tool_use_id"] == "toolu_1" && second[2]["content"].arrayValue?[0]["is_error"] == false, "as a tool_result block")

        let http2 = FakeHTTP()
        http2.handler = { _, _ in FakeHTTP.Answer(body: "{\"stop_reason\":\"refusal\",\"content\":[]}") }
        let refused = await WorkforceEngine(store: store, http: http2).run(store.doc.members.first { $0.name == "Nova" }!, input: "x", origin: "chat")
        equal(refused.error, "The model declined this request.", "a refusal fails the run")
        check(http2.body(0)["output_config"].isNull, "no effort is sent when none is set")
        let http3 = FakeHTTP()
        http3.handler = { _, _ in FakeHTTP.Answer(body: "{\"stop_reason\":\"max_tokens\",\"content\":[{\"type\":\"text\",\"text\":\"Half an ans\"}]}") }
        let cut = await WorkforceEngine(store: store, http: http3).run(store.doc.members.first { $0.name == "Nova" }!, input: "x", origin: "chat")
        equal(cut.output, "Half an ans\n\n(cut off at the length limit)", "a cut-off answer says so")
        let models = try? await WFProviderClient.models(provider: .openai, baseURL: "https://api.deepseek.com/v1/", apiKey: "k", http: {
            let http = FakeHTTP()
            http.handler = { _, _ in FakeHTTP.Answer(body: "{\"data\":[{\"id\":\"b\"},{\"id\":\"a\"}]}") }
            return http
        }())
        equal(models, ["a", "b"], "model ids are loaded and sorted")
    }

    @MainActor
    static func engineA2AAndSchedules() async {
        let store = makeStore()
        store.setMeta { $0.mode = .a2a }
        let http = FakeHTTP()
        let engine = WorkforceEngine(store: store, http: http)
        engine.calendar = singapore
        http.handler = { _, _ in chat("Morning brief ready.") }
        let tools = engine.builtinTools(for: store.doc.members.first { $0.name == "Nova" }!, doc: store.doc)
        check(tools.first?.name == "send_message" && (tools.first?.description.contains("Atlas (Coordinator)") ?? false) && (tools.first?.description.contains("You [human]") ?? false), "A2A offers send_message to every other member")

        var atlas = store.doc.coordinator!
        var schedule = WFSchedule()
        schedule.kind = .daily
        schedule.time = "07:00"
        schedule.prompt = "Prepare the morning brief."
        atlas.schedules = [schedule]
        try? store.save(atlas)
        engine.now = { at("2026-12-24T06:00:00+08:00") }
        store.settings.firstSeen[schedule.id] = at("2026-12-23T08:00:00+08:00")
        check(engine.fireDueSchedules().isEmpty, "a schedule is not due before its time")
        engine.now = { at("2026-12-24T07:00:05+08:00") }
        let fired = engine.fireDueSchedules()
        equal(fired.count, 1, "a schedule fires when its time has passed")
        equal(store.doc.coordinator?.schedules.first?.lastRunAt, at("2026-12-24T07:00:05+08:00"), "and is marked before the run starts")
        check(engine.fireDueSchedules().isEmpty, "it does not fire twice")
        for task in fired { await task.value }
        equal(store.runs.first?.origin, "schedule", "the run is recorded as a scheduled one")
        equal(http.body(0)["messages"].arrayValue?[1]["content"], "Prepare the morning brief.", "with the schedule's prompt")
    }

    // MARK: MCP client

    @MainActor
    static func mcpClient() async {
        let http = FakeHTTP()
        http.handler = { request, _ in
            let body = (try? JSONValue.parse(request.httpBody ?? Data())) ?? .null
            let id = body["id"].text()
            switch body["method"].stringValue {
            case "initialize":
                return FakeHTTP.Answer(headers: ["Content-Type": "text/event-stream", "Mcp-Session-Id": "session-9"],
                                       body: "event: message\ndata: {\"jsonrpc\":\"2.0\",\"method\":\"notifications/message\"}\n\nevent: message\ndata: {\"jsonrpc\":\"2.0\",\"id\":\(id),\n" + "data: \"result\":{\"protocolVersion\":\"2025-03-26\",\"capabilities\":{}}}\n\n")
            case "notifications/initialized":
                return FakeHTTP.Answer(status: 202, body: "")
            case "tools/list":
                if body["params"]["cursor"].isNull {
                    return FakeHTTP.Answer(body: "{\"jsonrpc\":\"2.0\",\"id\":\(id),\"result\":{\"tools\":[{\"name\":\"search\",\"description\":\"Search pages\",\"inputSchema\":{\"type\":\"object\",\"properties\":{\"q\":{\"type\":\"string\"}}}}],\"nextCursor\":\"p2\"}}")
                }
                return FakeHTTP.Answer(body: "{\"jsonrpc\":\"2.0\",\"id\":\(id),\"result\":{\"tools\":[{\"name\":\"fetch\"}]}}")
            case "tools/call":
                return FakeHTTP.Answer(body: "{\"jsonrpc\":\"2.0\",\"id\":\(id),\"result\":{\"content\":[{\"type\":\"text\",\"text\":\"Found 2 pages\"},{\"type\":\"image\",\"data\":\"…\"}],\"isError\":false}}")
            default:
                return FakeHTTP.Answer(status: 400, body: "")
            }
        }
        var connector = WFConnector()
        connector.name = "My  Notion!"
        connector.url = "https://mcp.example.com/mcp"
        let client = try! WFMCPClient.make(connector: connector, token: "tok", http: http)
        let tools = (try? await client.listTools()) ?? []
        equal(tools.map(\.name), ["search", "fetch"], "tools/list follows the cursor")
        equal(http.body(0)["params"]["protocolVersion"], "2025-06-18", "initialize offers the protocol version")
        equal(http.body(0)["params"]["clientInfo"]["name"], "LahLah OPC", "and names the app")
        check(http.body(1)["id"].isNull && http.body(1)["method"] == "notifications/initialized", "the initialized notification has no id")
        let later = http.requests[2]
        equal(later.value(forHTTPHeaderField: "Mcp-Session-Id"), "session-9", "the session id is sent back")
        equal(later.value(forHTTPHeaderField: "MCP-Protocol-Version"), "2025-03-26", "with the negotiated version")
        equal(later.value(forHTTPHeaderField: "Authorization"), "Bearer tok", "and the token")
        equal(later.value(forHTTPHeaderField: "Accept"), "application/json, text/event-stream", "Accept covers both answer types")
        let answer = try? await client.callTool("search", arguments: ["q": "plan"])
        equal(answer?.text, "Found 2 pages\n[image content]", "tool text is joined, other content is named")

        // Through the engine: the connector's tools are offered under their prefixed names and can be called.
        let store = makeStore()
        store.save(connector)
        var atlas = store.doc.coordinator!
        atlas.connectorIds = [connector.id]
        try? store.save(atlas)
        store.secrets.setSecret("tok", for: WFSecretKey.connector(connector.id))
        let mcp = http.handler
        let web = FakeHTTP()
        var modelCalls = 0
        web.handler = { request, index in
            if request.url?.host == "mcp.example.com" { return mcp(request, index) }
            modelCalls += 1
            return modelCalls == 1 ? toolCall("my_notion__search", ["q": "plan"]) : chat("Found them.")
        }
        let run = await WorkforceEngine(store: store, http: web).run(store.doc.coordinator!, input: "Search", origin: "chat")
        equal(run.output, "Found them.", "a run can use a connector's tool")
        let modelRequests = web.requests.filter { $0.url?.host == "api.openai.com" }
        let names = ((try? JSONValue.parse(modelRequests[0].httpBody ?? Data()))?["tools"].arrayValue ?? []).compactMap { $0["function"]["name"].stringValue }
        check(names.contains("my_notion__search") && names.contains("my_notion__fetch"), "connector tools are offered as <slug>__<tool>: \(names)")
        let toolMessage = (try? JSONValue.parse(modelRequests[1].httpBody ?? Data()))?["messages"].arrayValue?.last
        equal(toolMessage?["content"], "Found 2 pages\n[image content]", "and the result reaches the model")
    }
}
