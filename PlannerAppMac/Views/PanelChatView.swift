import AppKit
import SwiftUI

/// The chat with Claude Code or Codex, laid out like LahLah Video's AI panel: messages with
/// their activity ticks, and a composer with access, model, mic and Send.
struct PanelChatView: View {
    @ObservedObject var chat: PanelChat

    @ObservedObject private var voice = LahLahVoiceLink.shared
    @ObservedObject private var note = VoiceNote.shared
    @State private var boxFocused = false
    @State private var boxHeight: CGFloat = 36
    /// Bumped to give the message box the keyboard.
    @State private var focusRequest = 0

    /// One-tap starts for an empty chat. The panel's agent advises and edits the planner (to-dos,
    /// appointments, lists); it does not change the Workforce team, so the team prompts ask for advice.
    private static let ideaGroups: [(title: String, ideas: [String])] = [
        ("Run the company", [
            "Propose this quarter's strategy",
            "Research my market and competitors",
            "Plan a new product",
            "Draft replies to customer questions",
        ]),
        ("Manage the team", [
            "Which AI agent should I add for marketing, and what should its role be?",
            "Suggest the roles a one person company needs, and who reports to whom",
            "Summarise what got done this week from my to-dos",
        ]),
        ("Plan my day", [
            "What needs me today?",
            "What is overdue, and what should I chase first?",
        ]),
    ]

    var body: some View {
        VStack(spacing: 0) {
            messages
            voiceStatus
            composer
        }
        .onAppear {
            focusRequest += 1
            // Holding the right ⌥ key talks to the agent (Whisper, on this Mac).
            note.installKeyMonitor()
        }
        .onChange(of: chat.agent) { focusRequest += 1 }
    }

    // MARK: - Messages

    private var messages: some View {
        ScrollViewReader { proxy in
            ScrollView {
                VStack(alignment: .leading, spacing: 8) {
                    if chat.thread.messages.isEmpty {
                        empty
                    } else {
                        ForEach(chat.thread.messages) { PanelMessageView(message: $0) }
                    }
                    Color.clear.frame(height: 1).id("end")
                }
                .padding(12)
                .frame(maxWidth: .infinity, alignment: .leading)
            }
            .onChange(of: chat.thread.messages) { proxy.scrollTo("end", anchor: .bottom) }
            .onChange(of: chat.thread.id) { proxy.scrollTo("end", anchor: .bottom) }
            .onAppear { proxy.scrollTo("end", anchor: .bottom) }
        }
        .environment(\.openURL, OpenURLAction { url in
            // Report pages open in the app's page window, where their Reply boxes work.
            let file = url.scheme == nil ? URL(fileURLWithPath: url.path, relativeTo: HermesBridge.workspaceURL) : url
            if file.isFileURL, ["html", "htm"].contains(file.pathExtension.lowercased()) {
                AgentBrowser.shared.open(file, readAccess: HermesBridge.workspaceURL)
                return .handled
            }
            return .systemAction
        })
    }

    private var empty: some View {
        VStack(alignment: .leading, spacing: 6) {
            Text("What should the team work on?")
                .font(.ll(size: 14, weight: .bold))
                .accessibilityAddTraits(.isHeader)
            Text("Ask for advice on the business, or about your plan. \(chat.agent.title) edits your to-dos and appointments as you watch.")
                .font(.ll(size: 12.5))
                .foregroundStyle(LL.muted)
                .fixedSize(horizontal: false, vertical: true)
            ForEach(Self.ideaGroups, id: \.title) { group in
                Text(group.title.uppercased())
                    .font(.ll(size: 11, weight: .semibold))
                    .foregroundStyle(LL.muted)
                    .padding(.top, 8)
                    .accessibilityAddTraits(.isHeader)
                ForEach(group.ideas, id: \.self) { idea in
                    Button { chat.send(idea) } label: {
                        Text(idea)
                            .font(.ll(size: 12.5))
                            .multilineTextAlignment(.leading)
                            .frame(maxWidth: .infinity, alignment: .leading)
                            .padding(.horizontal, 10)
                            .padding(.vertical, 8)
                            .background(LL.card, in: RoundedRectangle(cornerRadius: 9))
                            .overlay(RoundedRectangle(cornerRadius: 9).strokeBorder(LL.hairlineStrong))
                            .contentShape(Rectangle())
                    }
                    .buttonStyle(.plain)
                    .accessibilityLabel(idea)
                    .accessibilityHint("Sends this to \(chat.agent.title)")
                }
            }
        }
    }

    // MARK: - Voice

    /// What the built-in voice note is doing (right ⌥, or the mic without LahLah Voice).
    @ViewBuilder private var voiceStatus: some View {
        let text: String? = switch note.phase {
        case .idle: nil
        case .recording: note.locked ? "Listening… click the mic to send" : "Listening… release to send"
        case .transcribing: note.modelReady ? "Writing what you said…" : "Getting the speech model ready (first time downloads about 600 MB)…"
        case .message(let message): message
        }
        if let text {
            HStack(spacing: 8) {
                Text(text).font(.ll(size: 12)).lineLimit(2)
                Spacer(minLength: 0)
                if note.phase == .recording {
                    Button("Cancel") { note.stop(send: false) }.buttonStyle(.link)
                }
            }
            .padding(.horizontal, 10)
            .padding(.vertical, 7)
            .background(LL.emberSoft, in: RoundedRectangle(cornerRadius: 9))
            .padding(.horizontal, 10)
        }
    }

    // MARK: - Composer

    private var listening: Bool { voice.state == .listening || note.phase == .recording }

    private var composer: some View {
        VStack(spacing: 4) {
            ZStack(alignment: .topLeading) {
                if chat.draft.isEmpty {
                    Text(listening ? "Listening… say what to change" : "Ask for a change, or about your plan")
                        .font(.ll(size: 13.5))
                        .foregroundStyle(LL.muted)
                        .padding(.leading, 5)
                        .allowsHitTesting(false)
                }
                PromptBox(text: $chat.draft, height: $boxHeight, focused: $boxFocused,
                          focusRequest: focusRequest, submit: submit)
                    .frame(height: boxHeight)
                    .accessibilityLabel("Message to \(chat.agent.title)")
            }
            HStack(spacing: 6) {
                PanelChatMenus(chat: chat)
                Spacer(minLength: 0)
                mic
                sendButton
            }
        }
        .padding(.horizontal, 8)
        .padding(.top, 8)
        .padding(.bottom, 6)
        .background(LL.card, in: RoundedRectangle(cornerRadius: 12))
        .overlay(RoundedRectangle(cornerRadius: 12)
            .strokeBorder(boxFocused || listening ? LL.ember : LL.hairlineStrong, lineWidth: boxFocused || listening ? 1.5 : 1))
        .padding(.horizontal, 10)
        .padding(.top, 8)
        .padding(.bottom, 10)
    }

    private var mic: some View {
        Button {
            focusRequest += 1
            if note.phase == .recording {
                note.stop(send: true)
            } else if voice.isInstalled {
                voice.toggleDictation()      // LahLah Voice types into the box.
            } else {
                note.start()
                note.locked = true
            }
        } label: {
            Image(systemName: listening ? "mic.fill" : voice.state == .working ? "ellipsis" : "mic")
                .font(.system(size: 14, weight: .semibold))
                .foregroundStyle(listening ? Color(red: 0.1, green: 0.1, blue: 0.12) : LL.ink)
                .frame(width: 32, height: 32)
                .background(listening ? LL.ember : LL.card, in: Circle())
                .overlay(Circle().strokeBorder(LL.ember, lineWidth: 1.5))
                .contentShape(Circle())
        }
        .buttonStyle(.plain)
        .help(voice.isInstalled ? "Speak with LahLah Voice. Click, talk, click again. Or hold right ⌥." : "Speak: click, talk, click again. Or hold right ⌥.")
        .accessibilityLabel("Speak to \(chat.agent.title)")
    }

    /// LahLah Video's `.btn.cta`, always solid so it is easy to find. With an empty box it does
    /// nothing; `.disabled` would fade it until it can barely be read.
    private var sendButton: some View {
        let ready = chat.running || !chat.draft.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty
        return Button {
            if chat.running { chat.stop() } else if ready { submit() }
        } label: {
            Text(chat.running ? "Stop" : "Send")
                .font(.ll(size: 13, weight: .bold))
                .foregroundStyle(chat.running ? LL.onInk : LL.onEmber)
                .padding(.horizontal, 16)
                .frame(height: 32)
                .background(chat.running ? LL.ink : LL.ember, in: RoundedRectangle(cornerRadius: 9))
                .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
        .help(chat.running ? "Stop the agent" : ready ? "Send (Return)" : "Type a message first")
        .accessibilityLabel(chat.running ? "Stop the agent" : "Send")
    }

    private func submit() {
        guard !chat.running else { return }
        let text = chat.draft
        chat.draft = ""
        chat.send(text)
    }
}

/// "Full access" and the model: the composer's two quiet menus.
private struct PanelChatMenus: View {
    let chat: PanelChat
    @AppStorage(PanelChat.accessKey) private var access = PanelChatAccess.full.rawValue
    @AppStorage private var model: String

    init(chat: PanelChat) {
        self.chat = chat
        _model = AppStorage(wrappedValue: chat.models[0].id, chat.modelKey)
    }

    var body: some View {
        HStack(spacing: 10) {
            Picker("What the agent may do", selection: $access) {
                ForEach(PanelChatAccess.allCases) { Text($0.title).tag($0.rawValue) }
            }
            .help("Full access runs commands and changes files without asking. Ask only reads and answers.")
            Picker("Model", selection: $model) {
                ForEach(chat.models, id: \.id) { Text($0.title).tag($0.id) }
            }
            .help("Which model answers")
        }
        .labelsHidden()
        .pickerStyle(.menu)
        .buttonStyle(.borderless)
        .controlSize(.small)
        .fixedSize()
        .tint(LL.muted)
    }
}

private struct PanelMessageView: View {
    let message: PanelChatMessage

    var body: some View {
        switch message.role {
        case .user:
            Text(message.text)
                .font(.ll(size: 13))
                .textSelection(.enabled)
                .padding(.horizontal, 11)
                .padding(.vertical, 7)
                .background(LL.select, in: RoundedRectangle(cornerRadius: 12))
                .frame(maxWidth: .infinity, alignment: .trailing)
                .padding(.leading, 36)
        case .error:
            Text(message.text)
                .font(.ll(size: 13))
                .foregroundStyle(LL.danger)
                .textSelection(.enabled)
                .padding(.horizontal, 11)
                .padding(.vertical, 8)
                .background(LL.dangerSoft, in: RoundedRectangle(cornerRadius: 9))
        case .agent:
            VStack(alignment: .leading, spacing: 2) {
                ForEach(Array(message.steps.enumerated()), id: \.offset) { index, step in
                    let now = message.live && index == message.steps.count - 1 && message.text.isEmpty
                    HStack(alignment: .firstTextBaseline, spacing: 6) {
                        Image(systemName: now ? "sparkle" : "checkmark")
                            .font(.system(size: 10, weight: .semibold))
                            .foregroundStyle(now ? LL.emberInk : LL.ok)
                            .frame(width: 13)
                        Text(step)
                            .font(.ll(size: 12))
                            .foregroundStyle(now ? LL.ink : LL.muted)
                    }
                }
                if !message.text.isEmpty {
                    Text(Self.rich(message.text))
                        .font(.ll(size: 13))
                        .lineSpacing(3)
                        .textSelection(.enabled)
                        .padding(.top, message.steps.isEmpty ? 0 : 4)
                } else if message.live, message.steps.isEmpty {
                    Text("Thinking…")
                        .font(.ll(size: 13))
                        .foregroundStyle(LL.muted)
                        .phaseAnimator([1.0, 0.45]) { view, opacity in view.opacity(opacity) }
                            animation: { _ in .easeInOut(duration: 0.7) }
                }
            }
            .frame(maxWidth: .infinity, alignment: .leading)
        }
    }

    /// Bold, code and links; line breaks kept as written.
    private static func rich(_ text: String) -> AttributedString {
        (try? AttributedString(markdown: text, options: .init(interpretedSyntax: .inlineOnlyPreservingWhitespace)))
            ?? AttributedString(text)
    }
}

// MARK: - The message box

/// A growing text box (Return sends, ⇧Return adds a line). An AppKit view, so LahLah Voice can
/// paste into it and pasted screenshots or dropped files become paths the agent can open.
private struct PromptBox: NSViewRepresentable {
    @Binding var text: String
    @Binding var height: CGFloat
    @Binding var focused: Bool
    var focusRequest: Int
    var submit: () -> Void

    func makeCoordinator() -> Coordinator { Coordinator(self) }

    func makeNSView(context: Context) -> NSScrollView {
        let view = PromptTextView()
        view.delegate = context.coordinator
        view.font = .ll(size: 13.5)
        view.textColor = NSColor(LL.ink)
        view.insertionPointColor = NSColor(LL.ember)
        view.drawsBackground = false
        view.isRichText = false
        view.allowsUndo = true
        view.textContainerInset = .zero
        view.isVerticallyResizable = true
        view.autoresizingMask = .width
        view.textContainer?.widthTracksTextView = true
        view.onFocus = { [coordinator = context.coordinator] in coordinator.setFocused($0) }
        let scroll = NSScrollView()
        scroll.drawsBackground = false
        scroll.hasVerticalScroller = false
        scroll.documentView = view
        return scroll
    }

    func updateNSView(_ scroll: NSScrollView, context: Context) {
        context.coordinator.parent = self
        guard let view = scroll.documentView as? PromptTextView else { return }
        if view.string != text { view.string = text }
        context.coordinator.measure(view)
        if context.coordinator.focusRequest != focusRequest {
            context.coordinator.focusRequest = focusRequest
            DispatchQueue.main.async { view.window?.makeFirstResponder(view) }
        }
    }

    final class Coordinator: NSObject, NSTextViewDelegate {
        var parent: PromptBox
        var focusRequest = 0

        init(_ parent: PromptBox) { self.parent = parent }

        func textDidChange(_ notification: Notification) {
            guard let view = notification.object as? NSTextView else { return }
            parent.text = view.string
            measure(view)
        }

        func textView(_ view: NSTextView, doCommandBy selector: Selector) -> Bool {
            guard selector == #selector(NSResponder.insertNewline(_:)),
                  NSApp.currentEvent?.modifierFlags.contains(.shift) != true, !view.hasMarkedText() else { return false }
            parent.submit()
            return true
        }

        func setFocused(_ focused: Bool) {
            DispatchQueue.main.async { self.parent.focused = focused }
        }

        /// Two lines tall at least, seven at most.
        func measure(_ view: NSTextView) {
            guard let container = view.textContainer, let layout = view.layoutManager else { return }
            layout.ensureLayout(for: container)
            let wanted = min(max(layout.usedRect(for: container).height.rounded(.up), 36), 130)
            guard wanted != parent.height else { return }
            DispatchQueue.main.async { self.parent.height = wanted }
        }
    }
}

private final class PromptTextView: NSTextView {
    var onFocus: ((Bool) -> Void)?

    override func becomeFirstResponder() -> Bool {
        let accepted = super.becomeFirstResponder()
        if accepted { onFocus?(true) }
        return accepted
    }

    override func resignFirstResponder() -> Bool {
        let resigned = super.resignFirstResponder()
        if resigned { onFocus?(false) }
        return resigned
    }

    override func paste(_ sender: Any?) {
        if let paths = AgentTerminalView.pastedPaths(from: .general) {
            insertText(paths, replacementRange: selectedRange())
        } else {
            pasteAsPlainText(sender)
        }
    }
}
