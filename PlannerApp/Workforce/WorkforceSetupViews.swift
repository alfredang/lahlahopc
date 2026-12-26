import SwiftUI
import UniformTypeIdentifiers

/// Setup: the company, connectors, skills, model providers, this device, and the team file.
struct WFSetupView: View {
    @Environment(Workforce.self) private var workforce
    @State private var editingConnector: WFConnector?
    @State private var editingSkill: WFSkill?
    @State private var editingProvider: WFProvider?
    @State private var exporting = false
    @State private var importing = false
    @State private var pendingImport: (data: Data, doc: WorkforceDoc)?
    @State private var note = ""
    @State private var showingConsent = false
    @State private var showsMoreProviders = false
    @State private var removingKey: WFProvider?
    @State private var testingKeys: Set<WFProvider> = []
    @State private var keyResults: [WFProvider: (works: Bool, message: String)] = [:]
    @State private var applyingToAll = false
    @State private var applyNote = ""

    private var doc: WorkforceDoc { workforce.store.doc }

    var body: some View {
        @Bindable var store = workforce.store
        Form {
            Group {
                Section {
                    TextField("Company name", text: Binding(get: { doc.companyName }, set: { value in workforce.store.setMeta { $0.companyName = value } }))
                    TextField("Mission", text: Binding(get: { doc.mission }, set: { value in workforce.store.setMeta { $0.mission = value } }), axis: .vertical)
                        .lineLimit(1...4)
                    TextField("About the business", text: Binding(get: { doc.about }, set: { value in
                        workforce.store.setMeta { $0.about = String(value.prefix(8_000)) }
                    }), prompt: Text("What you sell, to whom, how you earn and what you are working on."), axis: .vertical)
                        .lineLimit(2...10)
                        .accessibilityIdentifier("workforce.setup.about")
                    Picker("Coordinator", selection: Binding(get: { doc.coordinatorId ?? "" }, set: { value in
                        workforce.store.setMeta { $0.coordinatorId = value.isEmpty ? nil : value }
                    })) {
                        Text(doc.coordinatorId == nil ? (doc.coordinator.map { "Automatic (\($0.displayName))" } ?? "Automatic") : "Automatic").tag("")
                        ForEach(doc.members.filter(\.isAgent)) { Text($0.displayName).tag($0.id) }
                    }
                    Toggle("A person approves finished cards", isOn: Binding(get: { doc.reviewBeforeDone }, set: { value in
                        workforce.store.setMeta { $0.reviewBeforeDone = value }
                    }))
                } header: { Text("Company") } footer: {
                    Text("Agents are told the company name, the mission and what you write about the business. The coordinator gets new work in Hub & Spoke and sorts new cards in Kanban.")
                }

                Section {
                    ForEach(doc.connectors) { connector in
                        Button { editingConnector = connector } label: {
                            row(connector.name.isEmpty ? "Connector" : connector.name, connector.url, off: !connector.enabled)
                        }
                        .buttonStyle(.plain)
                    }
                    Button { editingConnector = WFConnector() } label: { Label("Add connector", systemImage: "plus") }
                        .accessibilityIdentifier("workforce.addConnector")
                } header: { Text("Connectors (MCP)") } footer: {
                    Text("A connector is a remote MCP server. Its tools become available to the agents you switch it on for.")
                }

                Section {
                    ForEach(doc.skills) { skill in
                        Button { editingSkill = skill } label: { row(skill.name.isEmpty ? "Skill" : skill.name, skill.description, off: false) }
                            .buttonStyle(.plain)
                    }
                    Button { editingSkill = WFSkill() } label: { Label("Add skill", systemImage: "plus") }
                } header: { Text("Skills") } footer: {
                    Text("A skill is a set of instructions you write once and give to any number of agents.")
                }

                Section {
                    ForEach(WFProvider.mainProviders) { mainProvider($0) }
                    DisclosureGroup(isExpanded: $showsMoreProviders) {
                        ForEach(WFProvider.moreProviders) { provider in
                            Button { editingProvider = provider } label: {
                                row(provider.title, hasKey(provider) ? "API key saved on this device" : "No API key", off: false)
                            }
                            .buttonStyle(.plain)
                            .accessibilityIdentifier("workforce.provider.\(provider.rawValue)")
                        }
                    } label: {
                        Text("More providers").accessibilityIdentifier("workforce.settings.moreProviders")
                    }
                } header: { Text("AI models") } footer: {
                    Text("Agents run on the provider you choose for each one, with your own API key. Keys stay in this device's Keychain.")
                }

                defaultModel

                Section {
                    Toggle("Run agents on this device", isOn: $store.settings.runsAgentsHere)
                    #if os(macOS)
                    Toggle("Claude Code agents may edit files and run commands", isOn: $store.settings.claudeCodeFullAccess)
                    Toggle("Receive incoming webhooks", isOn: $store.settings.webhookListenerOn)
                    if store.settings.webhookListenerOn {
                        LabeledContent("Port") {
                            TextField("Port", value: $store.settings.webhookPort, format: .number.grouping(.never)).frame(width: 80)
                        }
                    }
                    #endif
                    if store.settings.consented {
                        Button("Withdraw agreement to send data to model providers", role: .destructive) { store.settings.consented = false }
                    } else {
                        Button("Read and agree to the AI data notice") { showingConsent = true }
                    }
                    #if os(macOS)
                    Toggle("Keep the team in step with this Mac's agents and staff", isOn: Binding(get: { store.settings.mirrorsRoster }, set: { store.settings.mirrorsRoster = $0 }))
                        .accessibilityIdentifier("workforce.setup.mirror")
                    #endif
                    if !workforce.store.syncNote.isEmpty {
                        Text(workforce.store.syncNote).font(.ll(.footnote)).foregroundStyle(Theme.calendarMissed)
                    }
                } header: { Text("This device") } footer: {
                    #if os(macOS)
                    Text("With the first switch on, this Mac works the board's cards and fires schedules while the app is open. Incoming webhooks are accepted from this Mac only (127.0.0.1). With the last one on, the Claude Code staff agents on this Mac and the people in its HR roster (name, job title, department and manager only) are added to the team and kept up to date, so your iPhone and iPad show the same org chart.")
                    #else
                    Text("With this on, this device works the board's cards and fires schedules while the app is open. Leave it off to let your Mac do the work; the team and the board sync through iCloud.")
                    #endif
                }

                Section {
                    Button { exporting = true } label: { Label("Export team file", systemImage: "square.and.arrow.up") }
                    Button { importing = true } label: { Label("Import team file", systemImage: "square.and.arrow.down") }
                    if doc.members.isEmpty {
                        Button { workforce.store.createStarterTeam(withOwner: true) } label: { Label("Start a team: people and AI agents", systemImage: "sparkles") }
                        Button { workforce.store.createStarterTeam(withOwner: false) } label: { Label("Start a team: AI agents only", systemImage: "cpu") }
                        Button { workforce.loadSampleCompany() } label: { Label("Load a sample company", systemImage: "birthday.cake") }
                            .accessibilityIdentifier("workforce.setup.sample")
                    }
                    if !note.isEmpty { Text(note).font(.ll(.footnote)).foregroundStyle(Theme.secondaryText) }
                } header: { Text("Team file") } footer: {
                    Text("workforce.json holds the team, org chart, connectors, skills and board. It opens in LahLah OPC on iPhone, iPad, Mac, Android and Windows. API keys and secrets are never in it.")
                }
            }
            .listRowBackground(Theme.card)
        }
        .scrollContentBackground(.hidden)
        .background(Theme.bg)
        .formStyle(.grouped)
        .sheet(item: $editingConnector) { WFConnectorEditor(connector: $0) }
        .sheet(item: $editingSkill) { WFSkillEditor(skill: $0) }
        .sheet(item: $editingProvider) { WFProviderEditor(provider: $0) }
        .sheet(isPresented: $showingConsent) { WFConsentSheet() }
        .fileExporter(isPresented: $exporting, document: WFTeamFile(data: workforce.store.exportData()), contentType: .json, defaultFilename: "workforce") { result in
            if case .failure(let error) = result { note = error.localizedDescription } else { note = "Team file exported." }
        }
        .fileImporter(isPresented: $importing, allowedContentTypes: [.json]) { result in
            do {
                let url = try result.get()
                let scoped = url.startAccessingSecurityScopedResource()
                defer { if scoped { url.stopAccessingSecurityScopedResource() } }
                let data = try Data(contentsOf: url)
                pendingImport = (data, try WorkforceDoc(data: data))
            } catch {
                note = "Not imported: \(WorkforceEngine.text(of: error))"
            }
        }
        .confirmationDialog("Replace the team with this file?", isPresented: Binding(get: { pendingImport != nil }, set: { if !$0 { pendingImport = nil } }), titleVisibility: .visible) {
            Button("Replace team", role: .destructive) {
                guard let pending = pendingImport else { return }
                do {
                    try workforce.store.importData(pending.data)
                    note = "Imported \(pending.doc.members.count) members and \(pending.doc.cards.count) cards."
                } catch {
                    note = "Not imported: \(WorkforceEngine.text(of: error))"
                }
                pendingImport = nil
            }
        } message: {
            Text("Your \(doc.members.count) members and \(doc.cards.count) cards are replaced by the file's \(pendingImport?.doc.members.count ?? 0) members and \(pendingImport?.doc.cards.count ?? 0) cards, on all your Apple devices.")
        }
    }

    // MARK: AI models

    private func hasKey(_ provider: WFProvider) -> Bool {
        !workforce.store.secrets.secret(WFSecretKey.provider(provider)).isEmpty
    }

    /// One of the three main providers: its key status and the four things to do with a key.
    private func mainProvider(_ provider: WFProvider) -> some View {
        let saved = hasKey(provider)
        let id = provider.rawValue
        return VStack(alignment: .leading, spacing: 8) {
            HStack {
                Text(provider.title).font(.ll(.body, .semibold))
                Spacer()
                Text(saved ? "API key saved" : "No API key")
                    .font(.ll(.caption))
                    .foregroundStyle(saved ? Theme.accent : Theme.secondaryText)
                    .accessibilityIdentifier("workforce.settings.status.\(id)")
            }
            ViewThatFits(in: .horizontal) {
                HStack(spacing: 16) { keyButtons(provider, saved: saved); keyLinks(provider, saved: saved) }
                VStack(alignment: .leading, spacing: 8) {
                    HStack(spacing: 16) { keyButtons(provider, saved: saved) }
                    HStack(spacing: 16) { keyLinks(provider, saved: saved) }
                }
            }
            .font(.ll(.callout))
            if let result = keyResults[provider] {
                Text(result.message)
                    .font(.ll(.footnote))
                    .foregroundStyle(result.works ? Theme.secondaryText : Theme.calendarMissed)
                    .fixedSize(horizontal: false, vertical: true)
                    .accessibilityIdentifier("workforce.settings.result.\(id)")
            }
        }
        // Borderless, so each button in the row takes its own tap.
        .buttonStyle(.borderless)
        .confirmationDialog("Remove the \(provider.title) API key?", isPresented: Binding(get: { removingKey == provider }, set: { if !$0 { removingKey = nil } }),
                            titleVisibility: .visible) {
            Button("Remove key", role: .destructive) {
                workforce.store.secrets.setSecret("", for: WFSecretKey.provider(provider))
                keyResults[provider] = nil
                removingKey = nil
            }
            .accessibilityIdentifier("workforce.settings.remove.confirm")
        } message: {
            Text("The key is deleted from this device's Keychain. Agents on \(provider.title) stop working on this device until you enter a key again.")
        }
    }

    @ViewBuilder
    private func keyButtons(_ provider: WFProvider, saved: Bool) -> some View {
        Button(saved ? "Replace key" : "Enter key") {
            keyResults[provider] = nil
            editingProvider = provider
        }
            .accessibilityIdentifier("workforce.settings.key.\(provider.rawValue)")
        if saved {
            Button("Remove key", role: .destructive) { removingKey = provider }
                .accessibilityIdentifier("workforce.settings.remove.\(provider.rawValue)")
        }
    }

    @ViewBuilder
    private func keyLinks(_ provider: WFProvider, saved: Bool) -> some View {
        Button(testingKeys.contains(provider) ? "Testing…" : "Test key") { testKey(provider) }
            .disabled(!saved || testingKeys.contains(provider))
            .accessibilityIdentifier("workforce.settings.test.\(provider.rawValue)")
        if let url = provider.keyURL {
            Link("Get a key", destination: url)
                .accessibilityIdentifier("workforce.settings.getKey.\(provider.rawValue)")
        }
    }

    private func testKey(_ provider: WFProvider) {
        testingKeys.insert(provider)
        keyResults[provider] = nil
        let key = workforce.store.secrets.secret(WFSecretKey.provider(provider))
        let baseURL = workforce.store.settings.baseURL(provider)
        Task {
            keyResults[provider] = await WFProviderClient.testKey(provider: provider, baseURL: baseURL, apiKey: key, http: workforce.engine.http)
            testingKeys.remove(provider)
        }
    }

    /// The provider the default-model pickers show: the stored one (its model id may still be
    /// being typed), else the app default's.
    private var defaultProvider: WFProvider {
        WFProvider(rawValue: workforce.store.settings.defaultProvider) ?? .anthropic
    }

    /// "from Claude Opus 5.6" when the agents that would change share one model, else "from their current models".
    private func currentModels(of members: [WFMember]) -> String {
        let labels = Set(members.map { WFModelRef.newAgent(provider: $0.model.provider, model: $0.model.model).label })
        return labels.count == 1 ? "from \(labels.first ?? "")" : "from their current models"
    }

    private func setDefault(_ provider: WFProvider, model: String) {
        var settings = workforce.store.settings
        settings.defaultProvider = provider.rawValue
        settings.defaultModel = model
        workforce.store.settings = settings
        applyNote = ""
    }

    private var defaultModel: some View {
        let provider = defaultProvider
        let target = workforce.store.settings.newAgentModel
        let shownModel = target.provider == provider.rawValue ? target.model : ""
        let moving = doc.agents(notOn: target)
        let changing = moving.count
        let agents = "\(changing) AI agent\(changing == 1 ? "" : "s")"
        return Section {
            Picker("Provider", selection: Binding(get: { provider }, set: { setDefault($0, model: $0.model(keeping: target.model)) })) {
                // The three main providers, and any other that has a key on this device.
                ForEach(WFProvider.allCases.filter { WFProvider.mainProviders.contains($0) || $0 == provider || hasKey($0) }) {
                    Text($0.title).tag($0)
                }
            }
            .accessibilityIdentifier("workforce.settings.default.provider")
            if provider.modelChoices.isEmpty {
                TextField("Model id", text: Binding(get: { workforce.store.settings.defaultModel }, set: { setDefault(provider, model: $0) }),
                          prompt: Text("Type a model id"))
                    .wfPlainInput()
                    .accessibilityIdentifier("workforce.settings.default.modelId")
            } else {
                Picker("Model", selection: Binding(get: { shownModel }, set: { setDefault(provider, model: $0) })) {
                    if !provider.builtInModels.contains(shownModel) { Text(shownModel.isEmpty ? "Choose…" : shownModel).tag(shownModel) }
                    ForEach(provider.modelChoices, id: \.id) { Text($0.label).tag($0.id) }
                }
                .accessibilityIdentifier("workforce.settings.default.model")
            }
            Button("Use this model for all AI agents") {
                applyNote = ""
                applyingToAll = true
            }
            .accessibilityIdentifier("workforce.settings.applyAll")
            .confirmationDialog("Change \(agents) to \(target.label)?", isPresented: $applyingToAll, titleVisibility: .visible) {
                Button("Change \(agents)") {
                    guard changing > 0 else { return }
                    let changed = workforce.store.useModelForAllAgents(target)
                    applyNote = "Changed \(changed) AI agent\(changed == 1 ? "" : "s") to \(target.label)."
                }
                .disabled(changing == 0)
                .accessibilityIdentifier("workforce.settings.applyAll.confirm")
            } message: {
                Text(changing == 0
                     ? "Every AI agent is already on \(target.label) with the default effort. There is nothing to change."
                     : "\(agents) change\(changing == 1 ? "s" : "") \(currentModels(of: moving)) to \(target.label), switched-off agents included, and the effort goes back to the model's default. People are not changed. The team changes on all your Apple devices.")
            }
            if !applyNote.isEmpty {
                Text(applyNote).font(.ll(.footnote)).foregroundStyle(Theme.secondaryText)
                    .accessibilityIdentifier("workforce.settings.applyAll.note")
            }
        } header: { Text("Default model for new agents") } footer: {
            Text("New agents on this device start on \(target.label): a blank agent, a template, a starter team and the sample company. The choice is kept on this device, not in the team file.")
        }
    }

    private func row(_ title: String, _ detail: String, off: Bool) -> some View {
        HStack {
            VStack(alignment: .leading, spacing: 2) {
                Text(title).foregroundStyle(.primary)
                if !detail.isEmpty { Text(detail).font(.ll(.caption)).foregroundStyle(Theme.secondaryText).lineLimit(1) }
            }
            Spacer()
            if off { Text("Off").font(.ll(.caption)).foregroundStyle(Theme.faintText) }
            Image(systemName: "chevron.right").font(.system(size: 11, weight: .semibold)).foregroundStyle(Theme.faintText)
        }
        .contentShape(Rectangle())
    }
}

extension WFProvider {
    /// Where a key for this provider is created.
    var keyPage: String {
        switch self {
        case .anthropic: return "platform.claude.com"
        case .openai: return "platform.openai.com"
        case .deepseek: return "platform.deepseek.com"
        case .glm: return "z.ai (or open.bigmodel.cn in China)"
        case .kimi: return "platform.moonshot.ai (or platform.moonshot.cn in China)"
        case .openrouter: return "openrouter.ai"
        }
    }
}

/// The team file as a document, for the system's export sheet.
struct WFTeamFile: FileDocument {
    static var readableContentTypes: [UTType] { [.json] }
    var data: Data

    init(data: Data) { self.data = data }
    init(configuration: ReadConfiguration) throws { data = configuration.file.regularFileContents ?? Data() }
    func fileWrapper(configuration: WriteConfiguration) throws -> FileWrapper { FileWrapper(regularFileWithContents: data) }
}

struct WFConnectorEditor: View {
    @Environment(Workforce.self) private var workforce
    @Environment(\.dismiss) private var dismiss
    @State var connector: WFConnector
    @State private var token = ""
    @State private var testing = false
    @State private var result = ""
    @State private var failed = false

    private var isNew: Bool { !workforce.store.doc.connectors.contains { $0.id == connector.id } }

    var body: some View {
        NavigationStack {
            Form {
                Group {
                    Section {
                        TextField("Name", text: $connector.name, prompt: Text("e.g. DeepWiki")).accessibilityIdentifier("workforce.connector.name")
                        TextField("https://…/mcp", text: $connector.url).wfPlainInput().accessibilityIdentifier("workforce.connector.url")
                        Toggle("Enabled", isOn: $connector.enabled)
                        SecureField("Access token (optional)", text: $token)
                    } header: { Text("MCP server") } footer: {
                        Text("Remote MCP servers over Streamable HTTP. The token is sent as a Bearer header and stays in this device's Keychain. Tools appear to agents as \(connector.slug)__<tool>.")
                    }
                    Section {
                        Button(testing ? "Testing…" : "Test connection") { test() }
                            .disabled(testing || connector.url.isEmpty)
                            .accessibilityIdentifier("workforce.connector.test")
                        if !result.isEmpty {
                            Text(result).font(.ll(.footnote)).foregroundStyle(failed ? Theme.calendarMissed : Theme.secondaryText).textSelection(.enabled)
                                .accessibilityIdentifier("workforce.connector.result")
                        }
                    }
                    if !isNew {
                        Section { Button("Delete connector", role: .destructive) { workforce.store.deleteConnector(connector.id); dismiss() } }
                    }
                }
                .listRowBackground(Theme.card)
            }
            .scrollContentBackground(.hidden)
            .background(Theme.bg)
            .formStyle(.grouped)
            .navigationTitle(isNew ? "New connector" : connector.name)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) { Button("Cancel") { dismiss() } }
                ToolbarItem(placement: .confirmationAction) {
                    Button("Save") {
                        connector.url = connector.url.trimmingCharacters(in: .whitespacesAndNewlines)
                        workforce.store.secrets.setSecret(token, for: WFSecretKey.connector(connector.id))
                        workforce.store.save(connector)
                        dismiss()
                    }
                    .disabled(connector.name.trimmingCharacters(in: .whitespaces).isEmpty || connector.url.isEmpty)
                    .accessibilityIdentifier("workforce.connector.save")
                }
            }
            .onAppear { token = workforce.store.secrets.secret(WFSecretKey.connector(connector.id)) }
        }
        .wfSheetSize(width: 480, height: 460)
    }

    private func test() {
        testing = true
        result = ""
        let current = connector
        let secret = token
        Task {
            do {
                let tools = try await WFMCPClient.make(connector: current, token: secret, http: workforce.engine.http).listTools()
                failed = false
                result = tools.isEmpty ? "Connected. The server offers no tools." : "Connected. \(tools.count) tool\(tools.count == 1 ? "" : "s"): " + tools.map(\.name).joined(separator: ", ")
            } catch {
                failed = true
                result = WorkforceEngine.text(of: error)
            }
            testing = false
        }
    }
}

struct WFSkillEditor: View {
    @Environment(Workforce.self) private var workforce
    @Environment(\.dismiss) private var dismiss
    @State var skill: WFSkill

    private var isNew: Bool { !workforce.store.doc.skills.contains { $0.id == skill.id } }

    var body: some View {
        NavigationStack {
            Form {
                Group {
                    Section("Skill") {
                        TextField("Name", text: $skill.name, prompt: Text("e.g. House style"))
                        TextField("One line on when to use it", text: $skill.description)
                    }
                    Section("Instructions") {
                        TextField("What an agent with this skill should do, step by step.", text: $skill.instructions, axis: .vertical)
                            .lineLimit(6...24)
                    }
                    if !isNew {
                        Section { Button("Delete skill", role: .destructive) { workforce.store.deleteSkill(skill.id); dismiss() } }
                    }
                }
                .listRowBackground(Theme.card)
            }
            .scrollContentBackground(.hidden)
            .background(Theme.bg)
            .formStyle(.grouped)
            .navigationTitle(isNew ? "New skill" : skill.name)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) { Button("Cancel") { dismiss() } }
                ToolbarItem(placement: .confirmationAction) {
                    Button("Save") { workforce.store.save(skill); dismiss() }
                        .disabled(skill.name.trimmingCharacters(in: .whitespaces).isEmpty)
                }
            }
        }
        .wfSheetSize(width: 520, height: 560)
    }
}

struct WFProviderEditor: View {
    @Environment(Workforce.self) private var workforce
    @Environment(\.dismiss) private var dismiss
    var provider: WFProvider
    @State private var key = ""
    @State private var baseURL = ""
    @State private var testing = false
    @State private var result = ""
    @State private var failed = false

    var body: some View {
        NavigationStack {
            Form {
                Group {
                    Section {
                        SecureField("API key", text: $key).accessibilityIdentifier("workforce.provider.key")
                    } header: { Text("\(provider.title) API key") } footer: {
                        Text("Create a key at \(provider.keyPage). It is stored in this device's Keychain and sent only to \(provider.title).")
                    }
                    Section {
                        TextField(provider.defaultBaseURL, text: $baseURL).wfPlainInput()
                        if let china = provider.chinaBaseURL {
                            Button("Use the China endpoint") { baseURL = china }
                            Button("Use the international endpoint") { baseURL = "" }
                        }
                    } header: { Text("Base URL") } footer: {
                        Text("Leave empty for \(provider.defaultBaseURL).")
                    }
                    Section {
                        Button(testing ? "Testing…" : "Test the key (loads the model list)") { test() }
                            .disabled(testing || key.trimmingCharacters(in: .whitespaces).isEmpty)
                        if !result.isEmpty {
                            Text(result).font(.ll(.footnote)).foregroundStyle(failed ? Theme.calendarMissed : Theme.secondaryText)
                        }
                    }
                }
                .listRowBackground(Theme.card)
            }
            .scrollContentBackground(.hidden)
            .background(Theme.bg)
            .formStyle(.grouped)
            .navigationTitle(provider.title)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) { Button("Cancel") { dismiss() } }
                ToolbarItem(placement: .confirmationAction) {
                    Button("Save") {
                        workforce.store.secrets.setSecret(key, for: WFSecretKey.provider(provider))
                        workforce.store.settings.baseURLs[provider.rawValue] = baseURL.trimmingCharacters(in: .whitespacesAndNewlines)
                        dismiss()
                    }
                    .accessibilityIdentifier("workforce.provider.save")
                }
            }
            .onAppear {
                key = workforce.store.secrets.secret(WFSecretKey.provider(provider))
                baseURL = workforce.store.settings.baseURLs[provider.rawValue] ?? ""
            }
        }
        .wfSheetSize(width: 480, height: 460)
    }

    private func test() {
        testing = true
        result = ""
        let base = baseURL.trimmingCharacters(in: .whitespacesAndNewlines)
        let secret = key.trimmingCharacters(in: .whitespacesAndNewlines)
        // A key typed just now is saved first, then tested.
        workforce.store.secrets.setSecret(secret, for: WFSecretKey.provider(provider))
        workforce.store.settings.baseURLs[provider.rawValue] = base
        Task {
            let outcome = await WFProviderClient.testKey(provider: provider, baseURL: base.isEmpty ? provider.defaultBaseURL : base,
                                                         apiKey: secret, http: workforce.engine.http)
            failed = !outcome.works
            result = outcome.message
            testing = false
        }
    }
}
