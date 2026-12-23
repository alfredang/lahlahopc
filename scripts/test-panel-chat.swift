// The agent panel's chat: parsing Claude Code / Codex output and the arguments for a turn.
// Run: xcrun swiftc -parse-as-library PlannerAppMac/Services/PanelChatStream.swift scripts/test-panel-chat.swift -o /tmp/planner-panel-chat-tests && /tmp/planner-panel-chat-tests
import Foundation

@main
struct PanelChatTests {
    static var failures = 0
    static func check(_ ok: Bool, _ name: String) {
        if !ok { failures += 1; print("FAIL: \(name)") }
    }

    static func main() {
        var turn = PanelChatTurn(messages: [PanelChatMessage(role: .user, text: "add milk")])
        for line in [
            #"{"type":"system","subtype":"init","session_id":"abc-1"}"#,
            #"{"type":"stream_event","event":{"type":"content_block_delta","delta":{"type":"text_delta","text":"On "}}}"#,
            #"{"type":"assistant","message":{"content":[{"type":"text","text":"On it."}]}}"#,
            #"{"type":"assistant","message":{"content":[{"type":"tool_use","name":"Bash","input":{"command":"\"/x/Planner/Hermes/planner\" 'add?title=Milk'"}}]}}"#,
            #"{"type":"assistant","parent_tool_use_id":"t1","message":{"content":[{"type":"text","text":"sub-agent"}]}}"#,
            #"{"type":"assistant","message":{"content":[{"type":"text","text":"Added."}]}}"#,
            #"{"type":"result","subtype":"success","session_id":"abc-1"}"#,
        ] { PanelChatStream.claude(line).forEach { turn.apply($0) } }
        check(turn.session == "abc-1" && turn.finished, "session kept, turn finished")
        check(turn.messages.map(\.text) == ["add milk", "On it.", "Added."], "bubbles: \(turn.messages.map(\.text))")
        check(turn.messages.last?.steps == ["Updating your plan: add"], "plan step: \(turn.messages.last?.steps ?? [])")
        check(!turn.messages.contains { $0.live }, "nothing left live")

        var codex = PanelChatTurn(messages: [])
        for line in [
            #"{"type":"thread.started","thread_id":"01a-2"}"#,
            #"{"type":"item.started","item":{"type":"command_execution","command":"ls"}}"#,
            #"{"type":"item.completed","item":{"type":"agent_message","text":"Done."}}"#,
            #"{"type":"turn.completed"}"#,
        ] { PanelChatStream.codex(line).forEach { codex.apply($0) } }
        check(codex.session == "01a-2" && codex.messages.map(\.text) == ["Done."], "codex turn")
        check(codex.messages.first?.steps == ["Running: ls"], "codex step")

        var failed = PanelChatTurn(messages: [PanelChatMessage(role: .agent, text: "", live: true)])
        failed.apply(.done(ok: false, error: "boom"))
        check(failed.messages.map(\.role) == [.error], "empty reply dropped, error shown")

        let full = PanelChatStream.arguments(claude: true, access: .full, model: "sonnet", session: "abc-1")
        check(full.contains("bypassPermissions") && full.suffix(2) == ["--resume", "abc-1"], "claude full + resume")
        let ask = PanelChatStream.arguments(claude: true, access: .ask, model: "", session: "--dangerous")
        check(!ask.contains("bypassPermissions") && !ask.contains("--resume") && !ask.contains("--model"), "claude ask")
        let c = PanelChatStream.arguments(claude: false, access: .ask, model: "gpt-6.1-terra", session: "01a-2")
        check(Array(c.prefix(3)) == ["exec", "resume", "01a-2"] && c.last == "-", "codex resume")
        check(c.contains("sandbox_mode=\"read-only\""), "codex ask is read-only")
        check(PanelChatStream.failure("Please run /login", code: 1).contains("not signed in"), "sign-in message")

        print(failures == 0 ? "All panel chat tests passed." : "\(failures) failed.")
        exit(failures == 0 ? 0 : 1)
    }
}
