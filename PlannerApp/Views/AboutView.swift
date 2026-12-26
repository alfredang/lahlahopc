import SwiftUI

/// House-style About screen: app card, developer card with link, and version row.
struct AboutView: View {
    #if os(iOS)
    @Environment(\.dismiss) private var dismiss
    #endif
    private let developerURL = URL(string: "https://www.tertiaryinfotech.com")!
    private let privacyURL = URL(string: "https://www.tertiaryinfotech.com/privacy")!
    private let termsURL = URL(string: "https://www.tertiaryinfotech.com/terms")!

    private var versionString: String {
        let info = Bundle.main.infoDictionary
        let short = info?["CFBundleShortVersionString"] as? String ?? "1.0"
        let build = info?["CFBundleVersion"] as? String ?? "1"
        return "\(short) (\(build))"
    }

    var body: some View {
        NavigationStack {
            ScrollView {
                VStack(alignment: .leading, spacing: 24) {

                    // App card
                    VStack(alignment: .leading, spacing: 10) {
                        Label("LahLah OPC", systemImage: "rectangle.connected.to.line.below")
                            .font(.ll(.title3, .bold))
                        Text("One Person Company")
                            .font(.ll(.subheadline, .semibold))
                            .foregroundStyle(Theme.accent)
                        Text("Run a company as one person. Build a team of AI agents and people, give each agent a role, instructions, a manager, tools, skills, a model and a schedule, and hand work out through a coordinator, a Kanban board or agent to agent. Your to-dos, appointments and calendar stay in the same place and sync through your personal iCloud.")
                            .foregroundStyle(Theme.secondaryText)
                    }
                    .frame(maxWidth: .infinity, alignment: .leading)
                    .cardSurface()

                    // Developer card
                    Text("DEVELOPER")
                        .font(.ll(.caption, .semibold))
                        .foregroundStyle(Theme.secondaryText)
                    VStack(alignment: .leading, spacing: 0) {
                        Label("Tertiary Infotech Academy Pte Ltd", systemImage: "building.2.fill")
                            .padding(.vertical, 14)
                        Divider()
                        Link(destination: developerURL) {
                            Label("tertiaryinfotech.com", systemImage: "globe")
                        }
                        .padding(.vertical, 14)
                    }
                    .padding(.horizontal, 16)
                    .background(Theme.card, in: Theme.cardShape)

                    // Legal card
                    Text("LEGAL")
                        .font(.ll(.caption, .semibold))
                        .foregroundStyle(Theme.secondaryText)
                    VStack(alignment: .leading, spacing: 0) {
                        Link(destination: privacyURL) {
                            Label("Privacy Policy", systemImage: "hand.raised.fill")
                                .frame(maxWidth: .infinity, alignment: .leading)
                        }
                        .accessibilityIdentifier("about.privacy")
                        .padding(.vertical, 14)
                        Divider()
                        Link(destination: termsURL) {
                            Label("Terms of Use", systemImage: "doc.text.fill")
                                .frame(maxWidth: .infinity, alignment: .leading)
                        }
                        .accessibilityIdentifier("about.terms")
                        .padding(.vertical, 14)
                    }
                    .padding(.horizontal, 16)
                    .background(Theme.card, in: Theme.cardShape)

                    // Sync card
                    Text("DATA & SYNC")
                        .font(.ll(.caption, .semibold))
                        .foregroundStyle(Theme.secondaryText)
                    HStack {
                        Label("iCloud sync", systemImage: "icloud.fill")
                        Spacer()
                        Text("Private database").foregroundStyle(Theme.secondaryText)
                    }
                    .cardSurface()

                    // Version row
                    HStack {
                        Text("Version")
                        Spacer()
                        Text(versionString).foregroundStyle(Theme.secondaryText)
                    }
                    .padding(.horizontal, 4)
                }
                .padding(22)
            }
            .navigationTitle("About")
            #if os(iOS)
            // On the iPhone and iPad this page opens as a sheet from the More menu.
            .toolbar {
                ToolbarItem(placement: .cancellationAction) { Button("Done") { dismiss() } }
            }
            #endif
        }
    }
}

#Preview {
    AboutView()
}

#Preview("Dark") {
    AboutView().preferredColorScheme(.dark)
}
