import SwiftUI
import SwiftData

/// Root navigation. House-style bottom tabs: the app's content first, then Feedback + About.
/// The iPhone shows the first four and puts the rest under More.
struct MainTabView: View {
    private enum Tab: Hashable {
        case planner, workforce, calendar, archive, settings, feedback, about
    }

    @State private var selection: Tab = .planner

    // Settings ▸ Appearance. Changing the accent rebuilds the tab content (`.id`) so every
    // view re-reads `Theme.accent`; the selected tab survives because it lives out here.
    @AppStorage(AccentTheme.storageKey) private var accentRaw = AccentTheme.ember.rawValue
    @AppStorage(AppearanceChoice.storageKey) private var appearanceRaw = AppearanceChoice.light.rawValue

    @Environment(\.modelContext) private var context

    /// Active dated items — watched so the notification schedule follows every change
    /// (capture bar, edits, iCloud sync from the Mac), not just launch and foreground.
    @Query(filter: #Predicate<PlannerItem> { !$0.isArchived && $0.date != nil })
    private var datedItems: [PlannerItem]

    private var scheduleFingerprint: Int {
        var hasher = Hasher()
        for item in datedItems {
            hasher.combine(item.id)
            hasher.combine(item.date)
            hasher.combine(item.title)
            hasher.combine(item.kindRaw)
            hasher.combine(item.assignedTo)
        }
        return hasher.finalize()
    }

    init() {
        #if DEBUG
        // Screenshot/test helper: `-openPlanner` (etc.) jumps straight to a tab at launch.
        if CommandLine.arguments.contains("-openWorkforce") {
            _selection = State(initialValue: .workforce)
        } else if CommandLine.arguments.contains("-openPlanner") {
            _selection = State(initialValue: .planner)
        } else if CommandLine.arguments.contains("-openCalendar") {
            _selection = State(initialValue: .calendar)
        } else if CommandLine.arguments.contains("-openUpdates") {
            _selection = State(initialValue: .planner)
        } else if CommandLine.arguments.contains("-openSettings") || CommandLine.arguments.contains("-openAppearance") {
            _selection = State(initialValue: .settings)
        } else if CommandLine.arguments.contains("-openAbout") {
            _selection = State(initialValue: .about)
        }
        #endif
    }

    var body: some View {
        TabView(selection: $selection) {
            // Updates, Tasks and Appointments share the Planner's top navigation.
            TodoListView()
                .tabItem { Label("Planner", systemImage: "checklist") }
                .tag(Tab.planner)

            // The team of people and AI agents: work, org chart, runs and setup.
            WorkforceHomeView()
                .tabItem { Label("Workforce", systemImage: "person.3.fill") }
                .tag(Tab.workforce)

            CalendarView()
                .tabItem { Label("Calendar", systemImage: "calendar") }
                .tag(Tab.calendar)

            ArchiveView()
                .tabItem { Label("Archive", systemImage: "archivebox.fill") }
                .tag(Tab.archive)

            NavigationStack { RemindersSettingsView() }
                .tabItem { Label("Settings", systemImage: "gearshape.fill") }
                .tag(Tab.settings)

            FeedbackView()
                .tabItem { Label("Feedback", systemImage: "bubble.left.and.bubble.right.fill") }
                .tag(Tab.feedback)

            AboutView()
                .tabItem { Label("About", systemImage: "info.circle.fill") }
                .tag(Tab.about)
        }
        .id(accentRaw)
        .tint(Theme.accent)
        .preferredColorScheme((AppearanceChoice(rawValue: appearanceRaw) ?? .light).colorScheme)
        .task(id: scheduleFingerprint) {
            // Debounce: a burst of changes (a sync import) re-arms once, after it settles.
            try? await Task.sleep(for: .seconds(2))
            guard !Task.isCancelled else { return }
            await ReminderScheduler.rescheduleAll(context: context)
        }
    }
}

#Preview {
    MainTabView()
        .modelContainer(for: PlannerItem.self, inMemory: true)
}
