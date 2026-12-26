import SwiftUI
import SwiftData

/// Which tab is showing and which More page is open. Home reads it to jump to a tab.
@Observable
final class AppNavigator {
    enum Tab: Hashable { case workforce, projects, tasks, schedule }

    /// The pages that used to be tabs. They open from the More menu on Workforce and Projects.
    enum More: String, Identifiable, CaseIterable {
        case archive, settings, feedback, about
        var id: String { rawValue }
        var title: String {
            switch self {
            case .archive: return "Archive"
            case .settings: return "Settings"
            case .feedback: return "Feedback"
            case .about: return "About"
            }
        }
        var symbol: String {
            switch self {
            case .archive: return "archivebox"
            case .settings: return "gearshape"
            case .feedback: return "bubble.left.and.bubble.right"
            case .about: return "info.circle"
            }
        }
    }

    var tab = Tab.workforce
    var more: More?
}

/// The top-bar menu that opens Archive, Settings, Feedback and About.
struct AppMoreMenu: View {
    @Environment(AppNavigator.self) private var navigator: AppNavigator?

    var body: some View {
        Menu {
            ForEach(AppNavigator.More.allCases) { page in
                Button { navigator?.more = page } label: { Label(page.title, systemImage: page.symbol) }
            }
        } label: {
            Image(systemName: "ellipsis.circle")
        }
        .accessibilityLabel("More")
        .accessibilityIdentifier("app.more")
    }
}

/// Root navigation: four bottom tabs. Workforce is the home page; Archive, Settings, Feedback
/// and About sit in its More menu.
struct MainTabView: View {
    @State private var navigator = AppNavigator()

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
        // Screenshot/test helper: `-openTasks` (etc.) jumps straight to a tab or a More page at launch.
        let arguments = CommandLine.arguments
        let navigator = AppNavigator()
        if arguments.contains("-openProjects") {
            navigator.tab = .projects
        } else if ["-openPlanner", "-openTasks", "-openUpdates", "-openAppointments", "-openUpcoming"].contains(where: arguments.contains) {
            navigator.tab = .tasks
        } else if arguments.contains("-openCalendar") || arguments.contains("-openSchedule") {
            navigator.tab = .schedule
        }
        if arguments.contains("-openSettings") || arguments.contains("-openAppearance") {
            navigator.more = .settings
        } else if arguments.contains("-openAbout") {
            navigator.more = .about
        } else if arguments.contains("-openArchive") {
            navigator.more = .archive
        } else if arguments.contains("-openFeedback") {
            navigator.more = .feedback
        }
        _navigator = State(initialValue: navigator)
        #endif
    }

    var body: some View {
        @Bindable var navigator = navigator
        TabView(selection: $navigator.tab) {
            // Home: KPIs, the org chart, key reminders and opportunities, then the team's work.
            WorkforceHomeView()
                .tabItem { Label("Workforce", systemImage: "person.3.fill") }
                .tag(AppNavigator.Tab.workforce)

            ProjectsView()
                .tabItem { Label("Projects", systemImage: "folder.fill") }
                .tag(AppNavigator.Tab.projects)

            // Tasks, Appointments and Updates share this tab's top navigation.
            TodoListView()
                .tabItem { Label("Tasks", systemImage: "checklist") }
                .tag(AppNavigator.Tab.tasks)

            CalendarView()
                .tabItem { Label("Schedule", systemImage: "calendar") }
                .tag(AppNavigator.Tab.schedule)
        }
        .id(accentRaw)
        .environment(navigator)
        .sheet(item: $navigator.more) { page in
            Group {
                switch page {
                case .archive: ArchiveView()
                case .settings:
                    NavigationStack {
                        RemindersSettingsView()
                            .toolbar {
                                ToolbarItem(placement: .cancellationAction) {
                                    Button("Done") { navigator.more = nil }
                                }
                            }
                    }
                case .feedback: FeedbackView()
                case .about: AboutView()
                }
            }
            .tint(Theme.accent)
        }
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
