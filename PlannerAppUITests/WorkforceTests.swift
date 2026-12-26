import XCTest

/// The Workforce tab: building a team, the org chart on Home, the three ways of giving work, and the
/// notice before anything is sent to a model provider. Runs on the in-memory demo store, so
/// nothing is saved, synced or sent.
final class WorkforceTests: XCTestCase {
    private func launch(_ extra: [String] = []) -> XCUIApplication {
        let app = XCUIApplication()
        app.launchArguments = ["-seedSampleData", "-openWorkforce"] + extra
        app.launch()
        return app
    }

    private func element(_ app: XCUIApplication, _ id: String) -> XCUIElement {
        app.descendants(matching: .any).matching(identifier: id).firstMatch
    }

    private func text(_ app: XCUIApplication, containing part: String) -> XCUIElement {
        // Selectable text reports its words as the value, not the label.
        app.descendants(matching: .any).matching(NSPredicate(format: "label CONTAINS %@ OR value CONTAINS %@", part, part)).firstMatch
    }

    func testStarterTeamShowsInTeamAndOrgChart() {
        let app = launch()
        let starter = element(app, "workforce.starter")
        XCTAssertTrue(starter.waitForExistence(timeout: 10))
        starter.tap()
        // Home is the first area and carries the org chart.
        XCTAssertTrue(element(app, "workforce.chart.You").waitForExistence(timeout: 5))
        XCTAssertTrue(element(app, "workforce.chart.Atlas").exists)
        XCTAssertEqual(element(app, "home.kpi.agents").label, "AI agents: 5")

        let areas = app.segmentedControls["workforce.areas"]
        XCTAssertFalse(areas.buttons["Org chart"].exists)
        areas.buttons["Work"].tap()
        XCTAssertTrue(element(app, "workforce.mode").waitForExistence(timeout: 5))
        areas.buttons["Team"].tap()
        XCTAssertTrue(element(app, "workforce.member.Atlas").waitForExistence(timeout: 5))
        XCTAssertTrue(element(app, "workforce.member.Nova").exists)
        XCTAssertTrue(element(app, "workforce.member.Echo").exists)
        XCTAssertTrue(element(app, "workforce.member.You").exists)
        XCTAssertTrue(app.staticTexts["Coordinator"].exists)

        areas.buttons["Home"].tap()
        XCTAssertTrue(element(app, "workforce.chart.You").waitForExistence(timeout: 5))
        XCTAssertTrue(element(app, "workforce.chart.Echo").exists)
    }

    func testAddAgentAppearsInTheTeam() {
        let app = launch(["-workforceDemo", "-workforceTeam"])
        let add = element(app, "workforce.addAgent")
        XCTAssertTrue(add.waitForExistence(timeout: 10))
        add.tap()
        let name = element(app, "workforce.member.name")
        XCTAssertTrue(name.waitForExistence(timeout: 5))
        name.tap()
        name.typeText("Scout")
        let role = element(app, "workforce.member.role")
        role.tap()
        role.typeText("Analyst")
        // A new agent reports to the coordinator unless the admin picks someone else.
        XCTAssertTrue(text(app, containing: "Atlas (Chief of Staff)").exists)
        element(app, "workforce.member.save").tap()
        XCTAssertTrue(element(app, "workforce.member.Scout").waitForExistence(timeout: 5))
        XCTAssertTrue(text(app, containing: "Analyst").exists)
    }

    func testKanbanCardGoesToTriage() {
        let app = launch(["-workforceDemo", "-workforceWork"])
        let mode = app.segmentedControls["workforce.mode"]
        XCTAssertTrue(mode.waitForExistence(timeout: 10))
        mode.buttons["Kanban"].tap()
        XCTAssertTrue(element(app, "workforce.column.triage").waitForExistence(timeout: 5))
        XCTAssertTrue(text(app, containing: "Plan the January promotion").exists)

        let composer = element(app, "workforce.composer")
        composer.tap()
        composer.typeText("Draft the price list")
        element(app, "workforce.send").tap()
        XCTAssertTrue(text(app, containing: "Draft the price list").waitForExistence(timeout: 5))
    }

    func testHubTaskAsksForAgreementThenNeedsAKey() {
        let app = launch(["-workforceWork"])
        let starter = element(app, "workforce.starter")
        XCTAssertTrue(starter.waitForExistence(timeout: 10))
        starter.tap()
        let composer = element(app, "workforce.composer")
        XCTAssertTrue(composer.waitForExistence(timeout: 5))
        composer.tap()
        composer.typeText("Plan next week")
        element(app, "workforce.send").tap()

        // Nothing leaves the device before the notice is agreed.
        let agree = element(app, "workforce.consent.agree")
        XCTAssertTrue(agree.waitForExistence(timeout: 5))
        XCTAssertTrue(text(app, containing: "Nothing is sent to Tertiary Infotech").exists)
        agree.tap()

        // No key has been added, so the run stops with what to do next and offers a report.
        XCTAssertTrue(text(app, containing: "API key in Settings").waitForExistence(timeout: 10))
        XCTAssertTrue(element(app, "workforce.report").exists)
    }

    func testRunsListOpensARun() {
        let app = launch(["-workforceDemo", "-workforceRuns"])
        let run = text(app, containing: "Draft a one-page plan")
        XCTAssertTrue(run.waitForExistence(timeout: 10))
        run.tap()
        XCTAssertTrue(text(app, containing: "approve the offer").waitForExistence(timeout: 5))
        // The steps the agent took are folded away until asked for.
        app.buttons["Steps (3)"].tap()
        XCTAssertTrue(text(app, containing: "Asked Nova (Market Researcher)").waitForExistence(timeout: 5))
    }

    /// Swipes the Settings form up until the control is on screen (its rows are made as they scroll in).
    @discardableResult
    private func scroll(_ app: XCUIApplication, to id: String) -> XCUIElement {
        let found = element(app, id)
        // Short drags without a fling, so a row is never thrown past the screen; up first, then back down.
        func drag(from: CGFloat, to: CGFloat) {
            app.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: from))
                .press(forDuration: 0.05, thenDragTo: app.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: to)))
        }
        for _ in 0..<16 where !(found.exists && found.isHittable) { drag(from: 0.7, to: 0.4) }
        for _ in 0..<24 where !(found.exists && found.isHittable) { drag(from: 0.4, to: 0.7) }
        return found
    }

    /// A button in a confirmation dialog: by its identifier, else the topmost button with that title.
    private func dialogButton(_ app: XCUIApplication, _ id: String, title: String) -> XCUIElement {
        let byID = app.buttons.matching(identifier: id).firstMatch
        if byID.waitForExistence(timeout: 3) { return byID }
        let titled = app.buttons.matching(NSPredicate(format: "label == %@", title))
        return titled.element(boundBy: max(titled.count - 1, 0))
    }

    func testAIModelsKeyAndDefaultModelForANewAgent() {
        let app = launch(["-workforceDemo", "-workforceSetup"])
        // The three main providers, each with its status and a link to get a key.
        let status = scroll(app, to: "workforce.settings.status.anthropic")
        XCTAssertTrue(status.waitForExistence(timeout: 10))
        XCTAssertEqual(status.label, "No API key")
        XCTAssertTrue(element(app, "workforce.settings.getKey.anthropic").exists)
        XCTAssertFalse(element(app, "workforce.settings.remove.anthropic").exists)
        XCTAssertFalse(element(app, "workforce.settings.test.anthropic").isEnabled)

        // Enter a key: it is saved and the row says so.
        element(app, "workforce.settings.key.anthropic").tap()
        let key = element(app, "workforce.provider.key")
        XCTAssertTrue(key.waitForExistence(timeout: 5))
        key.tap()
        key.typeText("sk-ant-not-a-real-key")
        element(app, "workforce.provider.save").tap()
        XCTAssertTrue(status.waitForExistence(timeout: 5))
        XCTAssertEqual(status.label, "API key saved")
        XCTAssertEqual(element(app, "workforce.settings.key.anthropic").label, "Replace key")
        XCTAssertTrue(element(app, "workforce.settings.test.anthropic").isEnabled)
        XCTAssertEqual(scroll(app, to: "workforce.settings.status.openai").label, "No API key")
        XCTAssertEqual(scroll(app, to: "workforce.settings.status.deepseek").label, "No API key")

        // Remove it again, after the question.
        scroll(app, to: "workforce.settings.remove.anthropic").tap()
        XCTAssertTrue(text(app, containing: "Remove the Claude API key?").waitForExistence(timeout: 5))
        dialogButton(app, "workforce.settings.remove.confirm", title: "Remove key").tap()
        XCTAssertTrue(element(app, "workforce.settings.key.anthropic").waitForExistence(timeout: 5))
        XCTAssertEqual(status.label, "No API key")

        // The other providers are one tap away.
        scroll(app, to: "workforce.settings.moreProviders").tap()
        XCTAssertTrue(scroll(app, to: "workforce.provider.openrouter").waitForExistence(timeout: 5))
        XCTAssertTrue(element(app, "workforce.provider.glm").exists)

        // Choose the default model for new agents.
        scroll(app, to: "workforce.settings.default.provider").tap()
        app.buttons["OpenAI"].tap()
        scroll(app, to: "workforce.settings.default.model").tap()
        app.buttons["GPT-6.3 Astra"].tap()
        XCTAssertTrue(text(app, containing: "start on GPT-6.3 Astra").waitForExistence(timeout: 5))

        // A new agent starts on it.
        app.segmentedControls["workforce.areas"].buttons["Team"].tap()
        let add = element(app, "workforce.addAgent")
        XCTAssertTrue(add.waitForExistence(timeout: 5))
        add.tap()
        XCTAssertTrue(element(app, "workforce.member.name").waitForExistence(timeout: 5))
        let model = scroll(app, to: "workforce.member.model")
        XCTAssertTrue(model.exists)
        XCTAssertTrue(text(app, containing: "GPT-6.3 Astra").exists)
        XCTAssertTrue(text(app, containing: "OpenAI").exists)
    }

    func testUseTheDefaultModelForAllAgentsAsksFirst() {
        let app = launch(["-workforceDemo", "-workforceSetup"])
        let areas = app.segmentedControls["workforce.areas"]
        scroll(app, to: "workforce.settings.default.provider").tap()
        app.buttons["DeepSeek"].tap()
        let apply = scroll(app, to: "workforce.settings.applyAll")
        XCTAssertTrue(apply.exists)

        // The question says how many agents change and to which model. Without a yes, nothing changes.
        apply.tap()
        let question = text(app, containing: "Change 5 AI agents to DeepSeek V4.1 Flash (1214)?")
        XCTAssertTrue(question.waitForExistence(timeout: 5))
        let cancel = app.buttons["Cancel"]
        if cancel.exists { cancel.tap() } else { app.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.12)).tap() }
        XCTAssertTrue(question.waitForNonExistence(timeout: 5))
        XCTAssertFalse(element(app, "workforce.settings.applyAll.note").exists)
        areas.buttons["Team"].tap()
        let atlas = element(app, "workforce.member.Atlas")
        XCTAssertTrue(atlas.waitForExistence(timeout: 5))
        XCTAssertTrue(atlas.label.contains("Opus 5.6"), atlas.label)

        // With a yes, every AI agent moves and the person stays as they were.
        areas.buttons["Settings"].tap()
        scroll(app, to: "workforce.settings.applyAll").tap()
        XCTAssertTrue(question.waitForExistence(timeout: 5))
        dialogButton(app, "workforce.settings.applyAll.confirm", title: "Change 5 AI agents").tap()
        let note = scroll(app, to: "workforce.settings.applyAll.note")
        XCTAssertTrue(note.waitForExistence(timeout: 5))
        XCTAssertEqual(note.label, "Changed 5 AI agents to DeepSeek V4.1 Flash (1214).")
        areas.buttons["Team"].tap()
        XCTAssertTrue(atlas.waitForExistence(timeout: 5))
        for name in ["Atlas", "Oracle", "Nova", "Forge", "Echo"] {
            let row = element(app, "workforce.member.\(name)")
            XCTAssertTrue(row.label.contains("deepseek-flash"), row.label)
        }
        XCTAssertFalse(element(app, "workforce.member.You").label.contains("deepseek"))
    }

    func testAboutLinksToPrivacyAndTerms() {
        let app = XCUIApplication()
        app.launchArguments = ["-seedSampleData", "-openAbout"]
        app.launch()
        XCTAssertTrue(app.staticTexts["One Person Company"].waitForExistence(timeout: 10))
        app.swipeUp()
        XCTAssertTrue(element(app, "about.privacy").waitForExistence(timeout: 5))
        XCTAssertTrue(element(app, "about.terms").exists)
    }
}
