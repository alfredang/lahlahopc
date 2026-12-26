import SwiftUI
import SwiftData

/// Which lists are projects. Same rule as the Mac: a folder under the top-level "Projects" list
/// that has no sub-folders of its own.
enum ProjectCatalog {
    static let rootName = "Projects"

    static func root(in lists: [PlannerList]) -> PlannerList? {
        lists.first { $0.parent == nil && $0.name.caseInsensitiveCompare(rootName) == .orderedSame }
    }

    /// Every project, in the order the lists are arranged.
    static func projects(in lists: [PlannerList]) -> [PlannerList] {
        guard let root = root(in: lists) else { return [] }
        return leaves(under: root)
    }

    private static func leaves(under list: PlannerList) -> [PlannerList] {
        ManualOrder.sortedPinnedFirst(list.children ?? [], pinned: { $0.isPinned }, position: { $0.sortOrder })
            .flatMap { child in (child.children ?? []).isEmpty ? [child] : leaves(under: child) }
    }

    /// The groups between Projects and the project, e.g. "Clients ▸ Retail". Empty for a project
    /// that sits straight under Projects.
    static func group(of project: PlannerList) -> String {
        var names: [String] = []
        var node = project.parent
        while let current = node, current.parent != nil {
            names.insert(current.name, at: 0)
            node = current.parent
        }
        return names.joined(separator: " ▸ ")
    }
}

/// The Projects tab: every project with its open to-dos and next date. A project is a list
/// under "Projects", so it is the same data the Mac shows in its Projects section.
struct ProjectsView: View {
    @Environment(\.modelContext) private var context
    @Query(sort: \PlannerList.createdAt) private var lists: [PlannerList]

    @State private var searchText = ""
    @State private var showingNew = false
    @State private var newName = ""
    @State private var renaming: PlannerList?
    @State private var renameText = ""
    @State private var deleting: PlannerList?

    private var projects: [PlannerList] { ProjectCatalog.projects(in: lists) }

    private var shown: [PlannerList] {
        let query = searchText.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !query.isEmpty else { return projects }
        return projects.filter {
            $0.name.localizedCaseInsensitiveContains(query) || ProjectCatalog.group(of: $0).localizedCaseInsensitiveContains(query)
        }
    }

    var body: some View {
        NavigationStack {
            Group {
                if projects.isEmpty {
                    ContentUnavailableView {
                        Label("No projects yet", systemImage: "folder")
                    } description: {
                        Text("A project keeps its to-dos, appointments and pages in one place.")
                    } actions: {
                        Button("Add a project") { beginNew() }
                            .llButton(prominent: true)
                            .accessibilityIdentifier("projects.addFirst")
                    }
                } else if shown.isEmpty {
                    ContentUnavailableView.search(text: searchText)
                } else {
                    List {
                        Group {
                            ForEach(shown) { project in
                                NavigationLink { ListDetailView(list: project) } label: { row(project) }
                                    .accessibilityIdentifier("projects.row.\(project.name)")
                                    .swipeActions(edge: .trailing) {
                                        Button("Delete", systemImage: "trash", role: .destructive) { deleting = project }
                                        Button("Rename", systemImage: "pencil") { beginRename(project) }
                                    }
                                    .contextMenu {
                                        Button("Rename", systemImage: "pencil") { beginRename(project) }
                                        Button("Delete", systemImage: "trash", role: .destructive) { deleting = project }
                                    }
                            }
                        }
                        .listRowBackground(Theme.card)
                    }
                    .scrollContentBackground(.hidden)
                    .background(Theme.bg)
                    .searchable(text: $searchText, prompt: "Search projects")
                }
            }
            .frame(maxWidth: .infinity, maxHeight: .infinity)
            .background(Theme.bg)
            .navigationTitle("Projects")
            .toolbar {
                ToolbarItem(placement: .topBarTrailing) {
                    Button { beginNew() } label: { Image(systemName: "plus") }
                        .accessibilityLabel("Add project")
                        .accessibilityIdentifier("projects.add")
                }
                ToolbarItem(placement: .topBarTrailing) { AppMoreMenu() }
            }
            .alert("New project", isPresented: $showingNew) {
                TextField("Project name", text: $newName)
                Button("Cancel", role: .cancel) {}
                Button("Add") { create() }
            } message: {
                Text("It is added under your Projects list and syncs to your other devices.")
            }
            .alert("Rename project", isPresented: Binding(get: { renaming != nil }, set: { if !$0 { renaming = nil } })) {
                TextField("Project name", text: $renameText)
                Button("Cancel", role: .cancel) { renaming = nil }
                Button("Save") { commitRename() }
            }
            .confirmationDialog("Delete this project?", isPresented: Binding(get: { deleting != nil }, set: { if !$0 { deleting = nil } }),
                                titleVisibility: .visible, presenting: deleting) { project in
                Button("Delete project", role: .destructive) {
                    withAnimation { context.delete(project) }
                    deleting = nil
                }
                Button("Cancel", role: .cancel) { deleting = nil }
            } message: { project in
                Text("“\(project.name)” is removed. Its to-dos and appointments are kept and leave the project.")
            }
        }
    }

    private func row(_ project: PlannerList) -> some View {
        let open = (project.items ?? []).filter { !$0.isArchived && !$0.isDone }
        let pending = open.filter { $0.kind == .task }.count
        let next = open.compactMap { item in item.date.map { (date: $0, title: item.title) } }
            .filter { $0.date >= Calendar.current.startOfDay(for: Date()) }
            .min { $0.date < $1.date }
        let group = ProjectCatalog.group(of: project)
        return HStack(spacing: 12) {
            Image(systemName: "folder.fill")
                .foregroundStyle(Theme.accent)
                .frame(width: 26)
            VStack(alignment: .leading, spacing: 3) {
                Text(project.name).font(.ll(.body, .semibold)).lineLimit(1)
                if !group.isEmpty {
                    Text(group).font(.ll(.caption)).foregroundStyle(Theme.faintText).lineLimit(1)
                }
                if let next {
                    Text("Next: \(next.date.formatted(.dateTime.weekday(.abbreviated).day().month(.abbreviated))) · \(next.title)")
                        .font(.ll(.caption))
                        .foregroundStyle(Theme.secondaryText)
                        .lineLimit(1)
                }
            }
            Spacer(minLength: 8)
            Text(pending == 0 ? "No open tasks" : "\(pending) pending")
                .font(.ll(.caption, .semibold))
                .foregroundStyle(pending == 0 ? Theme.faintText : Theme.accent)
                .fixedSize()
        }
        .padding(.vertical, 4)
    }

    private func beginNew() {
        newName = ""
        showingNew = true
    }

    private func beginRename(_ project: PlannerList) {
        renameText = project.name
        renaming = project
    }

    private func commitRename() {
        let name = renameText.trimmingCharacters(in: .whitespacesAndNewlines)
        if !name.isEmpty { renaming?.name = name }
        renaming = nil
    }

    /// Adds the project under Projects, making that list first when this is the first project.
    private func create() {
        let name = newName.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !name.isEmpty else { return }
        let root = ProjectCatalog.root(in: lists) ?? {
            let made = PlannerList(name: ProjectCatalog.rootName)
            context.insert(made)
            return made
        }()
        context.insert(PlannerList(name: name, parent: root))
        try? context.save()
    }
}

#Preview {
    ProjectsView()
        .modelContainer(for: PlannerItem.self, inMemory: true)
}
