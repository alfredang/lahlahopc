import XCTest

/// The four bottom tabs and the Home page: KPIs, org chart, key reminders and key opportunities.
/// Runs on the seeded sample data and the in-memory demo team, so nothing is saved, synced or sent.
final class HomeNavigationTests: XCTestCase {
    private func launch(_ extra: [String] = []) -> XCUIApplication {
        let app = XCUIApplication()
        app.launchArguments = ["-seedSampleData"] + extra
        app.launch()
        return app
    }

    private func element(_ app: XCUIApplication, _ id: String) -> XCUIElement {
        app.descendants(matching: .any).matching(identifier: id).firstMatch
    }

    private func text(_ app: XCUIApplication, containing part: String) -> XCUIElement {
        app.descendants(matching: .any).matching(NSPredicate(format: "label CONTAINS %@ OR value CONTAINS %@", part, part)).firstMatch
    }

    /// A tab button. The iPhone has a bottom tab bar; the iPad draws the same tabs at the top,
    /// where they are plain buttons.
    private func tab(_ app: XCUIApplication, _ name: String) -> XCUIElement {
        let inBar = app.tabBars.buttons[name].firstMatch
        return inBar.exists ? inBar : app.buttons[name].firstMatch
    }

    /// Scrolls the page until the element can be tapped.
    private func reveal(_ app: XCUIApplication, _ target: XCUIElement) {
        for _ in 0..<5 where !(target.exists && target.isHittable) { app.swipeUp() }
    }

    /// Scrolls the page a little at a time until the element is on it. A full swipe can carry a
    /// short section past the top of a tall screen, where a lazy form drops it again.
    private func scroll(_ app: XCUIApplication, until target: XCUIElement) {
        let window = app.windows.firstMatch
        for _ in 0..<10 where !target.exists {
            window.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.6))
                .press(forDuration: 0.05, thenDragTo: window.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.4)))
        }
    }

    /// Keeps a picture with the test result, and in `SHOT_DIR` when the run sets one.
    private func shoot(_ name: String) {
        let shot = XCUIScreen.main.screenshot()
        let attachment = XCTAttachment(screenshot: shot)
        attachment.name = name
        attachment.lifetime = .keepAlways
        add(attachment)
        if let directory = ProcessInfo.processInfo.environment["SHOT_DIR"] {
            try? shot.pngRepresentation.write(to: URL(fileURLWithPath: directory).appendingPathComponent("\(name).png"))
        }
    }

    func testFourTabsWithWorkforceAsHome() {
        let app = launch(["-workforceDemo"])
        XCTAssertTrue(tab(app, "Workforce").waitForExistence(timeout: 10))
        for name in ["Projects", "Tasks", "Schedule"] { XCTAssertTrue(tab(app, name).exists, "\(name) tab") }
        for old in ["Planner", "Calendar", "Archive"] { XCTAssertFalse(tab(app, old).exists, "\(old) is no longer a tab") }
        if app.tabBars.firstMatch.exists {
            // Four tabs fit the bar, so the system adds no More tab.
            XCTAssertEqual(app.tabBars.buttons.count, 4)
            XCTAssertTrue(tab(app, "Workforce").isSelected)
        }
        XCTAssertTrue(app.segmentedControls["workforce.areas"].buttons["Home"].isSelected)

        tab(app, "Tasks").tap()
        XCTAssertTrue(app.navigationBars["Tasks"].waitForExistence(timeout: 5))
        XCTAssertTrue(text(app, containing: "All Tasks").exists)
        XCTAssertTrue(text(app, containing: "Submit tender proposal").exists)
        shoot("tasks")
        tab(app, "Schedule").tap()
        XCTAssertTrue(app.navigationBars["Schedule"].waitForExistence(timeout: 5))
        shoot("schedule")
        tab(app, "Projects").tap()
        XCTAssertTrue(app.navigationBars["Projects"].waitForExistence(timeout: 5))
    }

    /// A team mirrored from a Mac: its people and Claude Code agents on the chart, and each agent's
    /// role, model, tools, skills and instructions on its page. The roster here is made up.
    func testMirroredTeamShowsOnTheChartWithEachAgentsConfiguration() {
        let app = launch(["-workforceRosterDemo"])
        let agents = element(app, "home.kpi.agents")
        XCTAssertTrue(agents.waitForExistence(timeout: 10))
        XCTAssertEqual(agents.label, "AI agents: 5")
        for name in ["Mei Tan", "Atlas", "Nova", "Arun Pillai", "Grace Wong"] {
            XCTAssertTrue(element(app, "workforce.chart.\(name)").exists, "\(name) is on the chart")
        }
        shoot("home-roster")

        // Ten people report to Arun: the column shows five until it is opened.
        XCTAssertFalse(element(app, "workforce.chart.Omar Farid").exists)
        let more = element(app, "workforce.chart.showAll.Arun Pillai")
        reveal(app, more)
        XCTAssertEqual(more.label, "Show all 10")
        more.tap()
        XCTAssertTrue(element(app, "workforce.chart.Omar Farid").waitForExistence(timeout: 5))

        // An agent's page: role, model, instructions, tools and skills from its agent file.
        let atlas = element(app, "workforce.chart.Atlas")
        for _ in 0..<4 where !atlas.isHittable { app.swipeDown() }
        atlas.tap()
        let role = element(app, "workforce.member.role")
        XCTAssertTrue(role.waitForExistence(timeout: 5))
        XCTAssertEqual(role.value as? String, "Chief of Staff")
        XCTAssertTrue(text(app, containing: "Owns the schedule and the morning brief.").exists)
        shoot("agent-config-top")
        // The iPad shows the page as a shorter sheet, so the instructions start below the fold.
        let instructions = text(app, containing: "Keep the owner's week clear.")
        scroll(app, until: instructions)
        XCTAssertTrue(instructions.waitForExistence(timeout: 5), "the agent file's instructions")
        let runsOn = text(app, containing: "runs on Claude Code on the Mac")
        scroll(app, until: runsOn)
        XCTAssertTrue(runsOn.exists, "where the agent runs")
        let model = text(app, containing: "claude-opus-5-5")
        scroll(app, until: model)
        XCTAssertTrue(model.exists, "the model")
        let tools = element(app, "workforce.member.claudeTools")
        reveal(app, tools)
        XCTAssertTrue(tools.label.contains("All tools"))
        let worksWith = element(app, "workforce.member.claudeConnectors")
        reveal(app, worksWith)
        XCTAssertTrue(worksWith.label.contains("Planner, Google Calendar, Gmail"), "what it works with")
        shoot("agent-config-tools")
        let skills = element(app, "workforce.member.claudeSkills")
        reveal(app, skills)
        XCTAssertTrue(skills.label.contains("calendar-sync, morning-brief"))
        shoot("agent-config-skills")
        app.buttons["Cancel"].firstMatch.tap()

        // A person's page shows the department and where the record comes from.
        tab(app, "Workforce").tap()
        app.segmentedControls["workforce.areas"].buttons["Team"].tap()
        let grace = element(app, "workforce.member.Grace Wong")
        reveal(app, grace)
        grace.tap()
        XCTAssertTrue(text(app, containing: "From the HR roster on your Mac").waitForExistence(timeout: 5))
        XCTAssertTrue(text(app, containing: "Sales Executive").exists)
        shoot("person")
    }

    func testHomeShowsKpisChartRemindersAndOpportunities() {
        let app = launch(["-workforceDemo"])
        let agents = element(app, "home.kpi.agents")
        XCTAssertTrue(agents.waitForExistence(timeout: 10))
        XCTAssertEqual(agents.label, "AI agents: 5")
        XCTAssertEqual(element(app, "home.kpi.projects").label, "Projects: 1")
        XCTAssertEqual(element(app, "home.kpi.tasks").label, "Pending tasks: 5")
        XCTAssertTrue(element(app, "workforce.chart.You").exists)
        XCTAssertTrue(element(app, "workforce.chart.Atlas").exists)
        shoot("home-top")

        // Built on the device from the sample items: yesterday's unticked appointment and the critical to-do.
        let overdue = text(app, containing: "overdue:")
        reveal(app, overdue)
        XCTAssertTrue(overdue.exists)
        XCTAssertTrue(text(app, containing: "Top priority: Submit tender proposal (due tomorrow)").exists)

        // The demo team's last answer to the opportunity scan.
        let scan = element(app, "home.scan")
        reveal(app, scan)
        XCTAssertTrue(text(app, containing: "loyalty cards").exists)
        XCTAssertEqual(scan.label, "Scan again")
        shoot("home-bottom")
    }

    func testKpiTilesOpenTeamProjectsAndTasks() {
        let app = launch(["-workforceDemo"])
        let tasks = element(app, "home.kpi.tasks")
        XCTAssertTrue(tasks.waitForExistence(timeout: 10))
        tasks.tap()
        XCTAssertTrue(app.navigationBars["Tasks"].waitForExistence(timeout: 5))
        tab(app, "Workforce").tap()
        element(app, "home.kpi.projects").tap()
        XCTAssertTrue(app.navigationBars["Projects"].waitForExistence(timeout: 5))
        tab(app, "Workforce").tap()
        element(app, "home.kpi.agents").tap()
        XCTAssertTrue(element(app, "workforce.member.Atlas").waitForExistence(timeout: 5))
        XCTAssertTrue(app.segmentedControls["workforce.areas"].buttons["Team"].isSelected)
    }

    func testOpportunityScanAsksForAgreementThenNeedsAKey() {
        let app = launch()
        let starter = element(app, "workforce.starter")
        XCTAssertTrue(starter.waitForExistence(timeout: 10))
        XCTAssertEqual(element(app, "home.kpi.agents").label, "AI agents: 0")
        starter.tap()
        let scan = element(app, "home.scan")
        reveal(app, scan)
        XCTAssertTrue(text(app, containing: "No opportunities yet").exists)
        XCTAssertEqual(scan.label, "Ask Atlas to scan")
        scan.tap()

        // The same notice as any other task: nothing is sent before it is agreed.
        let agree = element(app, "workforce.consent.agree")
        XCTAssertTrue(agree.waitForExistence(timeout: 5))
        agree.tap()
        // No key has been added, so the run opens and says what to do next.
        XCTAssertTrue(text(app, containing: "API key in Settings").waitForExistence(timeout: 10))
    }

    func testProjectsTabListsAndAddsAProject() {
        let app = launch(["-workforceDemo", "-openProjects"])
        XCTAssertTrue(element(app, "projects.row.AI-MMS").waitForExistence(timeout: 10))
        shoot("projects")
        element(app, "projects.add").tap()
        let field = app.alerts.textFields.firstMatch
        XCTAssertTrue(field.waitForExistence(timeout: 5))
        field.typeText("Website relaunch")
        app.alerts.buttons["Add"].tap()
        let row = element(app, "projects.row.Website relaunch")
        XCTAssertTrue(row.waitForExistence(timeout: 5))
        row.tap()
        XCTAssertTrue(app.navigationBars["Website relaunch"].waitForExistence(timeout: 5))

        tab(app, "Workforce").tap()
        XCTAssertEqual(element(app, "home.kpi.projects").label, "Projects: 2")
    }

    func testMoreMenuOpensArchiveSettingsFeedbackAndAbout() {
        // From Projects, where no other control is called Settings.
        let app = launch(["-openProjects"])
        let more = element(app, "app.more")
        XCTAssertTrue(more.waitForExistence(timeout: 10))
        for page in ["Archive", "Settings", "Feedback", "About"] {
            more.tap()
            let item = app.buttons[page].firstMatch
            XCTAssertTrue(item.waitForExistence(timeout: 5), "\(page) in the More menu")
            item.tap()
            XCTAssertTrue(app.navigationBars[page].waitForExistence(timeout: 5), "\(page) opens")
            app.buttons["Done"].firstMatch.tap()
            XCTAssertTrue(app.navigationBars[page].waitForNonExistence(timeout: 5), "\(page) closes")
        }
    }
}
