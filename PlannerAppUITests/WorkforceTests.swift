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
