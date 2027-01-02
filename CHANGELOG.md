# Changelog

## [4.35.0] — 2027-01-03

See how a team works at a glance, and find an agent at once.

### Added
- **A team's own page.** Click a team to see its structure as a picture, with each member's name, role and AI model.
  Kanban is a line from the new task to Done, Hub & Spoke has the lead in the middle, and in A2A every member is joined to
  every other. Everyone shows the whole company. Under the picture are the steps in words and, for Kanban, the cards on the board now (spec 82).
- **Search on the Agent and Human pages**, by name, role, department, badge or AI model (spec 83).
- **The org chart follows the departments.** People who report to the same person are grouped by department, in one
  column under each, and a person can be in more than one (**Also in**, in their editor). The chart opens on the CEO and
  the direct reports; **Show** opens a box, and **Expand All** and **Collapse All** open or close them all (spec 80).
- **Tokens and API cost** in **AI Providers**: tokens in and out for each provider and model over the last 30 days or this
  month, the estimated cost of what ran on an API key, and prices you can change (spec 81).

## [4.34.0] — 2027-01-01

The company ontology learns from every source the company has, and every agent is re-trained on it each month.

### Added
- **LahLah Card connector.** Connect your LahLah Card with an API key from its Settings page. Then paste a signature, a business card
  or an email into the chat and ask the agent to add the lead: after your yes it is in your LahLah Card contacts, leads
  and opportunities, on the website and in the phone apps (spec 77).
- **The Company Ontology learns from more than email and files.** **Update from Sources…** can also read the calendar, meeting
  minutes and transcripts in Google Drive, accounting records in QuickBooks or Xero, and the team's own finished work. As before, an agent
  only reads and only proposes, and you accept each proposal. Payroll, bank accounts, balances and payments are never read (spec 78).
- **Ontology re-training** (built in, the second row of Agentic Workflows). Every month each active agent goes through the Company Ontology
  again, the pages that changed first, and says what it will do differently. You choose the day, or press **Re-train all now** (spec 79).
- **An agent that missed the re-training is flagged in red**, on the Agent page and at the top of its own page, with **Re-train now** (spec 79).

### Changed
- **Scan Email and Files…** is now called **Update from Sources…**.
- A scheduled scan reads only what is new since the last one, repeats every day at first, and a standing authorisation can last up
  to 365 days (it was 90) (spec 78).

## [4.33.0] — 2027-01-01

CEO Update is about what can grow the business (spec 39).

### Added
- **Start onboarding on an agent's own page**, in Profile, with where the agent stands beside it. It says **Onboard again**
  once the agent has confirmed (spec 29).

### Changed
- **An opportunity is a chance to grow revenue**: a new client, a bigger or repeat order, a group class, a tender, a partnership or a
  new product that buyers ask for. **Every quotation** to send, re-send or follow up is an opportunity too, also when the sale is agreed.
- **Small things stay out of CEO Update**: one person's question, a registration, a payment, an invoice, or something your staff can
  settle, such as a change of laptop or room. They stay in the full report.
- This counts for the reports your agents write from now on. Entries you already have stay as they are.

### Fixed
- Saving an agent's page no longer removes an onboarding confirmation that came in while the page was open.

## [4.32.0] — 2027-01-01

Teams of the type A2A speak the Agent2Agent protocol 1.0 (https://github.com/a2aproject/A2A), inside the team and past it (spec 76).

### Added
- **Agents of an A2A team keep a conversation.** An agent that gets a message sees what the two said before in this task.
- **An agent can ask back.** It answers "Input required:" with its question, the sender answers, and the same task goes on.
  The Execution page shows the A2A task and its state.
- **Outside agents.** An agent made with other software joins your team by its Agent Card: on an agent's page, **AI Model ▸
  Powered by ▸ Outside agent (A2A)**, with its address, an access token and **Read Its Card**. It gets the text of the
  message and nothing else.
- **Your agents for other A2A programs.** **Company Setting ▸ Agents ▸ A2A** lets programs on the same computer read the
  cards of your A2A teams' agents and give them tasks, with an access token. It is off until you switch it on, and
  nothing outside the computer can reach it.

### Changed
- The links to LahLah Voice go to its new address, https://alfredang.github.io/LahLahVoice/.

## [4.31.0] — 2027-01-01

### Added
- **The AI assistant's panel can be made wider or narrower.** Drag its left edge, which has a small grip; the pages take the rest. The
  width is remembered on this computer. It goes from 280 to a little over half of the page area, and the arrow keys move
  the edge too. The same on Windows and Mac (spec 38).

## [4.30.1] — 2027-01-01

### Changed
- **Prompt Library is the last row of the CEO part**, after CEO Notes: CEO Update, CEO Goals, CEO Appointments, CEO Calendar, CEO Notes, Prompt Library (spec 75).

## [4.30.0] — 2027-01-01

Routines, AI Providers and Company Setting in the sidebar, an agent's page in six groups, and a memory that is tidied every day.

### Added
- **The daily tidy.** Once a day an agent reads each memory (the company's, each project's, each team's, each agent's own)
  and takes out what is out of date, repeated or too small to matter. A memory is read when it has 8 entries or more that
  may go and something was saved since the last tidy. Instructions and kept entries are never touched, and a tidy never
  takes more than half. **Company Memory ▸ Memory rules** has the switch **Tidy the memories every day**, when it last
  ran, and **Tidy now**.
- **What the tidy took out.** Every entry that went in the last 30 days, with the reason or the entry it was merged into,
  and **Put back**. The list is kept on this computer.
- **Learning from what went wrong.** An agent now looks back on a task that failed too, when it used 3 tools or more, and
  saves one lesson for itself if there is one. A task you stopped is not looked back on.
- **Learnt by itself.** Under the switch Learns from its work, an agent's page says how many entries and skills it saved
  by itself.
- **AI Providers** is a page of its own in the sidebar, with a dot on its row while the choice in use does not work.
- **AGENTS.md for each agent.** An agent's own memory is also a file of its own, `agents/<agent id>/AGENTS.md` in the
  app's data folder, written as a memory.md. Change the file by hand and the memory follows; **Show AGENTS.md** in
  Agent memory shows where it is. The team file still carries the memory between your devices.
- **Use its own memory.** A switch at the top of an agent's Memory group, on for every agent. Off, the agent reads
  nothing from its own memory and saves nothing to it; the entries stay, and the company's, projects' and teams'
  memories work as before.
- **Delete all memory.** Removes every entry of an agent's own memory, the kept ones too, after asking.
- **Default tools and skills.** **Company Setting ▸ Agents** has the part **Default tools and skills**: what every agent
  has, switched on. A new company starts with Gmail, Google Calendar and Firecrawl; a connector it does not have yet is
  added without a sign-in. Add Planner, Board, a connector or a skill with **Add to the defaults**. On an agent's page a
  default says **Company default** where Remove was; switch it off there for that agent alone. Taking something off
  the defaults changes no agent.
- **Use the connectors of its AI account.** A switch at the top of an agent's Tools & Skills, on for every agent. Off,
  the agent uses only what you connected in the app, or an account of its own.
- **Badge ID.** Every agent has a number of its own, from A0001, on its card and in its Profile. A number is never given
  twice: an agent you delete has resigned, and **Company Setting ▸ Agents ▸ Resigned agents** lists it with its badge,
  name, role and day.
- **A skill from the chat box.** Paste an `npx skills add …` line into the chat, or write `/skill` and the skill, and
  the app adds it for the agent you are chatting with, switched on. You are asked first, as on the Skills page. No
  model is called, at any point of a chat, so it needs no key. In a team's chat the skill is for the lead.
- **The course labs on Kopi Kaki Co.** The sample now holds the projects and tasks of the website, the bank pitch deck
  and the launch posts, the group chat **Kopi Social Team** (Sasha with Rafi, Lin, Farah, Ivy and Pixel), and what
  Mia needs for the set-up lab, switched off until the lab switches it on.
- **The kopi-kaki folder without a download.** Loading Kopi Kaki Co. writes the labs' files to
  `Documents/LahLah OPC/kopi-kaki`, and the chat's **+** menu has the row **Sample folder: kopi-kaki** that attaches it.
  A file that is there is never replaced.

### Changed
- **A link in an answer.** An `https` address written alone in a chat answer is now a link. It opens in your browser,
  as every link does; any other kind of address stays plain words.
- **New group chat** with the name, the agents and the lead of a team that is there opens that team.
- **CEO Appointments.** The row Appointments is now **CEO Appointments**, with two tabs: **Today** and **Upcoming**,
  each with its count. They list what you have to follow, day by day: your appointments, then your open tasks that
  have a date. The row **Today** is gone from the sidebar: it is the first tab. A task says **Task** before its row
  and has its circle to tick.
- **CEO Calendar.** The row Calendar is now **CEO Calendar**, and it shows your open tasks that have a date beside
  your appointments, so both pages always show the same. A task's chip has an outline and a small circle. Deleting
  a task from its form asks **Delete this task?** first.
- **The CEO part of the sidebar** reads CEO Update, CEO Goals, CEO Appointments, CEO Calendar, CEO Notes, Prompt Library.
- **Prompt Library** (under CEO, spec section 75). The prompts you use again and again, kept as templates. Write a
  blank as `{{name}}`, or `{{name|ready answer}}`; the app fills in `{{today}}`, `{{weekday}}`, `{{company}}`,
  `{{ceo}}` and `{{agent}}` by itself. The templates are cards in their groups, with search, **Add Template**, Edit,
  Duplicate and **Delete**. **Use** shows a field for each blank and the finished prompt, then **Send** gives it as a
  task to the agent or team you pick, or **Copy** puts it on the clipboard. Fifteen starter templates come with the
  page; **More** adds the ones you deleted again, and **Bring In From Scheduled Jobs…** makes a template from each job
  an agent does. A chat box has a library button that puts a filled template in the box. Each sample company has six
  templates of its own. The templates are kept in the team file (`prompts`, `promptStarters`).
- **Company Ontology: an agent reads email and files and proposes pages** (spec section 74). **Scan Email and
  Files…** on the Company Ontology page opens a sheet: choose email (through Gmail, the last 30, 90 or 365 days,
  your own search words) and up to 10 folders and files, pick an agent, and press **Authorise This Scan**. Nothing is
  read before that press, and Cancel reads nothing. The scan is read only and held by the app: the agent gets a
  fixed list of tools that read and no others, whatever its own tools are; every call is checked; no email or file
  is sent, changed, labelled or deleted; at most 60 emails and 40 files, the first 6,000 characters of each; dot
  files, keys and password files are never opened. The result is **Proposals**, which you **Accept**, **Edit Then
  Accept** or **Reject** one by one, or **Accept All**. Nothing enters the ontology until you accept it. **Scans**
  keeps a record of every scan. **Repeat on a schedule** gives a standing authorisation for at most 90 days: the job
  **Ontology scan** then runs the same read-only scan at 9:00 every day, week or month and puts one line in CEO
  Update when proposals wait; **Withdraw** ends it. An agent on Codex cannot do a scan, since Codex cannot be held
  to reading only. In the team file: `ontologyScans` and `ontologyScanStanding` (names only, never a path).
- **CEO Goals.** The row CEO Goal in the sidebar, and its page, are now **CEO Goals**.
- **The sidebar.** Schedules is now **Routines**. **Archive** is in Work, after Tasks. **Providers** is now
  **Company Setting**, the last row of Company, with the tabs Agents, General, Data and About. The rows are
  **Scheduled Jobs** and **Agentic Workflows**.
- **An agent's page has six groups**: Profile, AI Model, Memory, Tools & Skills, Channels and Routines. Memory holds
  Learns from its work, Agent memory, Rules for this memory and Project memory. The company's memory is shown on
  Company ▸ Company Memory only.
- Agents are told to save only what will matter in a later task.
- Messages that say where to go use the new names, for example "Check the API key in AI Providers."

## [4.29.0] — 2027-01-01

Sign in to a ChatGPT or Claude subscription from the app, MiniMax, Providers, and Remove company.

### Added
- **Sign in from the app.** On the ChatGPT card, **Sign in with ChatGPT** shows a link and a one-time code: open the link,
  enter the code, and the app sees the sign-in by itself. The Claude card opens the sign-in page in your browser and takes
  the code it gives you. No Terminal is needed. The program of the plan (Codex or Claude Code) must be installed.
- **MiniMax** is a ninth provider: MiniMax-M4, M4 Highspeed and M3.1 Flash. Use an API key, or the Subscription Key of an
  M Plan.
- **Remove company**, beside **New company** on Company Profile. It asks first. The first company cannot be removed.

### Changed
- The sidebar's **Settings** page is now **Providers**.
- Choosing a company opens its **Company Profile**. The row of company cards is gone; the company menu at the top does it.

## [4.28.0] — 2027-01-01

An agent's page in five groups, connectors in groups, an allow list of tools and skills, rules for the memory, and one theme for the whole app.

### Added
- **An agent's page is in five groups.** Who am I, How I think, My capabilities, My channels and My routines are tabs in the
  agent's editor. Save and Cancel are for the whole editor.
- **Conversational style and voice.** An agent can talk in one of 14 styles (Default, Helpful, Concise, Technical, Creative,
  Teacher, Kawaii, Catgirl, Shakespeare, Surfer, Noir, Uwu, Philosopher, Hype). A style changes the wording only: facts and
  figures stay exact. The voice GPT-Live is saved with the agent; nothing speaks with it yet.
- **Usage.** Each run keeps the tokens its model reported. An agent's page shows the last 14 days as bars, for this agent or
  all agents, and a pie by agent. It counts the runs on this computer.
- **Company memory, Project memory and Providers** are shown on the agent's page, read only. **My channels** lists each chat
  service with Connected or Not connected for this agent.
- **System prompt** has Import instruction.md… and Export instruction.md….
- **Connectors in groups.** Ready to connect is sorted into Google, Microsoft, Communication, Productivity, Documents and
  files, Design, Payments, Research and web, Developer and data, and Other.
- **New connectors:** Microsoft 365, Jira, ClickUp, Asana, Todoist, Confluence, Box, Dropbox, PandaDoc, Higgsfield,
  Shopify and Plaid. Some need the service to allow the app first; the card says so. Jira and Confluence are one connection.
- **LahLah Voice, LahLah Drama and LahLah Video** are cards with a Download button that opens the app's download page.
- **Rules for the memory.** On the Company Memory page, **Memory rules** says after how long old entries are deleted: never, or 1, 3,
  6, 12 or 24 months. **It is 6 months until you change it.** Facts, preferences and commitments go; instructions stay. An entry in
  its last 30 days shows the day it goes, and a shorter time that deletes something at once asks first. You can also write your
  own rules in words, and every agent reads them.
- **Keep.** Press Keep on an important entry and it stays: age does not delete it, a full memory does not drop it, and no agent can
  change or forget it.
- **Rules for one agent's memory.** Open an agent on the Company Memory page, or its editor, to read and change its own memory and
  to give it another time and rules of its own.
- **An agent uses the connectors of its own AI account.** An agent on a Claude subscription reaches Gmail, Google Calendar, Google Drive,
  Notion and the other connectors you signed in to in Claude; an agent on an OpenAI subscription reaches those of ChatGPT. There is no
  sign-in in LahLah OPC and no Google client to make. On the Connectors page a card says "In your Claude account": press **Add**, then
  switch it on for an agent. **Use another account…** signs in with a different account, which is then used for every agent.
  Reading runs; a change waits for your yes. Through a ChatGPT account an agent can only read. Connectors that only your account has
  (Microsoft 365, for example) are cards too.
- **An allow list of tools and skills for each agent.** In the member editor, Tools and Skills each show what this agent may use, with a
  switch on every line. Switch one off and the agent cannot use it, while it keeps its place and its account; the ✕ takes it off the
  list. **Add to the list** has the rest: the company's own, every ready-made connector under **Ready to add** and every skill under
  **From the library**, which are added to the company and to that agent in one press. An agent has what is on its list and switched
  on, and nothing else.
- **Each agent can have its own account.** Under a connector that is on, choose **The company's** or **Its own**. Its own takes the
  account's name (an email address, for example) and its own sign-in or key: a sales agent writes from the sales mailbox, a finance
  agent from the finance one. The name is in the team file; the sign-in or key stays in secure storage on this computer, for that
  agent and that connector only. An agent with an account of its own never falls back to the company's: without its sign-in the task
  says "Sign in as sales@… for Ming". A question that waits for your yes names the account, and the agent is told which accounts are
  its own. For Gmail, Google opens on that address.
- **Three more ready-made connectors: Resend, Microsoft Outlook and Microsoft SharePoint.** Resend sends email from your own domain,
  with a sign-in in the browser or an API key. Outlook (mail, calendar, contacts) and SharePoint (sites, lists, pages) run an
  open-source program on your computer and need Node.js 20 or later: press **Sign in**, open the link, type the code, then press
  **Check**. A sign-in for an agent's own account is kept only when it is that address.
- **A report in points, with a link that opens the email.** A scheduled job's report for CEO Update is now one point for each thing: what it
  is, when it is due, and who does what next. A point that comes from an email ends with **Email**, which opens that email in Gmail, in
  the mailbox it is in. In the update's panel and in an execution every `https` address is a link you can press; no other kind of link opens.
- **A theme switch in the top bar**, left of AI assistant: a sun or a moon that changes the app between light and dark.

### Changed
- "Soul" is now **Persona**, "Instructions" is **System prompt**, "Tools" is **Connected tools** and "Its own memory and skills"
  is **Agent memory**. Nothing changes in the team file.
- **Theme** is in the order Dark, Light, System, and a new installation starts in Light. A theme you chose stays.
- **The Company Memory page has a new layout**: Company, Projects, Teams and Agents, each with its number of entries.
  A project, a team or an agent is one row that opens in place, and each entry shows why it was saved, who saved it and when.

### Fixed
- **Every company opens in the same theme.** The sample companies had a theme setting of their own, System, so they followed the
  computer's light or dark while your own company did not. The theme in Settings ▸ General now holds for the whole app.

## [4.27.0] — 2026-12-31

A video has sound, a skill keeps its reference files, and an agent opens a web page for you.

### Added
- **A video has a voice and music.** The agent gives each scene the words to say, and your computer's own voice says them over
  music: `say` on a Mac, the speech engine of Windows. No key is needed and nothing is sent to the web. The music is calm, upbeat or
  none, and the app makes it itself. It goes quieter while the voice speaks. The answer says "with a voice", "with music" or
  "without sound". A scene must be long enough for its words: about two words a second.
- **A skill from skills.sh keeps its reference files.** The text files in a skill's folder (references, templates, examples) are
  added with it, up to 40 files, and the agent opens one with `skill_read` when the skill's instructions point to it. A script among
  them is text to read: nothing is ever run.
- **"Open LinkedIn for me."** The agent you write to can open a web page in your browser with the new tool `page_open`. Only an
  https address, and the app asks you each time: **Open page** or **No**.

### Changed
- **Add from skills.sh…** lists up to 300 skills of a repository (was 50), so large collections show in full.
- The Skills dialog and the ask box say what is read: each skill's `SKILL.md` and the text files in its folder.

### Limits
- A skill's scripts are not run, so a skill that only works by running a program does less here than in a coding agent.
- A skill whose `SKILL.md` is longer than 40,000 characters is left out of the list.
- The voice is the computer's own: its language and sound depend on the voices installed. A computer without one makes the video
  with music only, and says so.
- On iPhone, iPad and in TIA LahLah OPC these parts are not there yet.

## [4.26.0] — 2026-12-31

Agents make a deck, a picture and a short video, and several agents answer in one chat.

### Added
- **An agent makes a PowerPoint deck, a picture and a short video.** With a folder attached to the chat, ask for a presentation, a
  picture for a social media post or a short video. The agent saves a `.pptx`, a `.png` or an `.mp4` in your folder, for example
  `outputs/deck/kopi-kaki.pptx`. Everything is made on your computer: no service is called, and a page the agent draws cannot reach
  the internet or run a script.
  - A deck has a title slide and up to 40 slides with bullets, speaker notes and pictures from your folder, in three looks: ember,
    dark and light. PowerPoint opens it without a Repair question.
  - A picture is 1080 × 1080 unless the agent is told another size, up to 2160 pixels a side.
  - A video is up to 20 scenes and 90 seconds, 1080 × 1920 unless told otherwise, without sound. Each scene zooms slowly and fades
    into the next. A computer that cannot make H.264 saves a WebM file and says so.
- **"Open it for me."** The agent you write to can open a file it made, or one you attached, with its own app: a page in the browser,
  a deck in PowerPoint, a picture or a video.
- **A saved picture is shown under the answer**, small, in place of its name. Press it to open it.
- **New group chat…** in the AI assistant's menu. Give it a name, tick two or more agents and choose the lead. It becomes a team
  you can change on the Teams page.
- **You see what each agent answered.** When an agent hands a part to another one, that answer is in the chat with the agent's face
  and name, before the final answer. A long one shows its start, with **Show more**.
- **Add from skills.sh…** on the Skills page. Type `owner/repo`, paste a skills.sh or GitHub link, or paste the whole
  `npx skills add …` line, press **Find skills** and add the ones you want. Only each skill's `SKILL.md` text is read: nothing in the
  repository is run.
- **Ask an agent to add a skill.** "Add the skill web-design from vercel-labs/agent-skills": the agent finds it, the app asks you
  first, and on **Add skill** it joins your skills and is switched on for that agent.
- **Export memory.md… and Import memory.md…** in an agent's own memory, beside its soul.md: the four parts as one text file. An
  import adds what is not there yet.

### Changed
- A question before a file is replaced by a deck, a picture or a video says what the new file will be, not its text.
- While an answer is being made, the line under the chat names the agent that is working: "Nova is working…".

## [4.25.0] — 2026-12-31

Give an agent your files and folders in the chat.

### Added
- **A + button in the chat box.** Choose **Files and photos…** or **Folder…**, drop them on the panel, or paste a picture. The
  agent reads text, code, tables, PDF, Word, PowerPoint, Excel and pictures. What you attach stays until you press **New chat**.
- **The agent saves its work in your folder.** With a folder attached it can write files there, for example
  `outputs/website/index.html`. Press a saved file under the answer to open it. It asks before it replaces a file of yours.
- It sees only what you attach, and hidden files stay out. An agent that gets work handed over in the chat sees the same files.

### Fixed
- **Agents on a Claude subscription had no tools with an older Claude Code** (before 2.1.221): they said they could not do
  the work, or wrote the tool calls as text. The app now has Claude Code wait for the tools before it starts.

## [4.24.0] — 2026-12-31

A new chat box for the AI assistant, with a model menu.

### Changed
- **The chat box is one card**: your words on top, and under them the round microphone and the **Send** button. Its border
  lights up while you type or speak.
- **Choose the model right in the box.** The menu at the bottom left has the models of the agent that answers (for a team,
  its lead). What you choose is saved on that agent, for this chat and its other work.

## [4.23.0] — 2026-12-31

A memory is in four parts.

### Changed
- **A memory has four tabs: Instructions, Facts, Preferences and Commitments**, each with its own text box and its count. It is the
  same for the company's handbook, a project, a team and an agent. What you type goes into the open tab, and an entry can be moved
  to another one with Edit.
- Nothing you saved is lost or changed: your instructions are under Instructions, and your notes are under Facts.
- An agent can save into a part too: what you like goes to Preferences, and what was promised goes to Commitments.
- **Clear memory** now says **Clear all memory**, because it empties all four parts.

## [4.22.0] — 2026-12-31

Settings in tabs, the AI set up in two steps, companies and samples one press away, and workflows that show how they are doing.

### Added
- **Settings ▸ AI models is made new.** Eight cards: Claude subscription, Claude API key, OpenAI subscription, OpenAI API key, and the keys
  of DeepSeek, Kimi, GLM and OpenRouter. Each says whether it is ready. Press one, connect it, and its models are there at once: press
  the model you want and new agents run on it. At the top is always what new agents run on, and whether it works.
- **Connect** saves an API key and tries it in one press. The first one that works is put in use by itself.
- **The microphone in the chat box works with LahLah Voice on a Mac**: one press starts dictation, a second press ends it, and your words
  are typed in the box. It needs LahLah Voice 1.2.0. On Windows the button shows how to speak, as before.
- **The company's name at the top of the sidebar is a menu.** It lists your companies and, under **Sample companies**, Kopi Kaki
  Co. and Drama Mama. Choose a sample and it opens already filled, as a company of its own: nothing is asked and nothing of your
  company is replaced. **Add or manage companies…** opens the window with Open, Remove and New company.
- **CEO Goal: a moving picture of the loop.** The agent recommends actions, you approve, the agent acts, you review and give the
  next actions, until the goal is reached. It plays a short example, and follows the real loop of the goal you open: whose turn it
  is, which round, and what is needed from you. Pause it or hide it; it stays still when your computer asks for reduced motion.
- **Edit and delete an agent from the org chart**: every agent's box has a pencil and a bin. The bin asks first, and offers to stop
  the agent instead.
- **Agentic workflows ▸ Workflow: status and last executions.** Each workflow shows Running, Completed, Failed, Stopped or Not run
  yet, when it last ran and how long that took, and up to 7 marks for its last executions. A failed one says why. Click the
  status to open its executions.
- **Company Ontology: ten default pages** from the start: Business, Customers, Suppliers, Products and Services, Processes,
  Rules, Policies, Systems, People and Roles, Glossary. Each says what it holds and has headings to fill in. Agents see one
  once you have saved it.
- **Agent onboarding is a built-in workflow** with its status and last executions in the list, also before there is an agent.
  Its runs are in Agentic workflows ▸ Execution too.
- **One line for all of them** above the list, for example "10 workflows: 1 running, 8 completed, 1 failed".

### Changed
- **When an update is ready, the app says so**: "New version … is available. Restart to update.", at the foot of the side bar and in Settings.
- **Settings has tabs**: AI models, Agents, General, Data and About. A tab with something to do has a dot.
- **Company Profile**: your companies and the sample companies are cards that say what is in them, in place of three boxes of buttons.
- **Pages use the whole window.** When you close the AI assistant, the page takes its room.
- "ChatGPT subscription" is now called "OpenAI subscription". It is the same thing: your ChatGPT plan, through Codex.
- A company whose sample data was cleared no longer keeps the sample's name.
- **The pages of the Company Ontology are plain text.** The first line says what the page holds and a line in capitals is a
  heading. Pages are saved as `.txt` files; `.md` files can still be brought in, and pages in Markdown look as before.
- **An agent reads every ontology page whole in its onboarding** (each was cut to 6,000 characters).
- **An agent that went through its onboarding has the badge Onboarded** (it said Confirmed).
- **An agent you rename still answers to its old name** in tasks, chats and boards, and a name can be in Chinese.
- **The times of a workflow are in words**: "Every day at 9:00, 12:00 and 15:00" instead of "Cron 0 9,12,15 * * *".

## [4.21.0] — 2026-12-31

LahLah OPC keeps itself up to date.

### Added
- **Settings ▸ Updates.** The app checks the latest release when it starts and every 4 hours. A newer version is downloaded
  in the background; when it is ready, **Restart to update** appears in Settings and under the version at the foot of the
  side bar. It is also installed when you quit. The app never restarts by itself, because a restart stops runs that are
  still going.
- The switch **Update LahLah OPC automatically** (on by default). Off, the app only says that a version is available, with
  **Download and install**.
- **Check for updates**, and **Open the download page** when an update could not be fetched.

### Notes
- Versions before 4.21.0 cannot update themselves: install 4.21.0 once from the download buttons. Your data is kept.
- Only the version of the latest release is asked for. Nothing about you or your company is sent.

## [4.20.0] — 2026-12-30

AI subscriptions get their own section in Settings, the agents' settings match the Mac edition, and the live board shows its cards again.

### Added
- **Settings ▸ AI subscriptions**, above AI models. Each subscription shows the program it works through and its state
  ("Signed in, Max plan", "Signed in with ChatGPT", "Not signed in", "Not installed"), with **New agents are powered by**,
  **Use this for all AI agents…** and **Check again** under the rows.
- **Agents on this computer** has two more settings: **Coordinator**, and **Agents on a subscription may use the shell and edit
  files**. The second is off unless you switch it on; with it on, an agent on a Claude or ChatGPT subscription can run commands
  and change files on this computer without asking.

### Changed
- In an agent's editor, "Runs on" is now **Powered by**.
- "Keep running in the background" is now **Keep running when the window is closed**, "Review before done" is **A person
  approves finished cards**, and the button to withdraw consent says what it withdraws.

### Fixed
- **Tasks ▸ Live team: the cards of a Kanban team were missing.** The columns showed their counts but the cards had slid out of
  sight, leaving large scroll bars. Seen on Windows.
- **An execution shows every step of its workflow.** Agents left out steps that needed no tool, or that they did together with another, so
  those said "Not reported". They are now asked to report each one before they answer.

## [4.19.0] — 2026-12-30

Talk to one agent, or to a whole team, from where it is listed.

### Added
- **Chat** on every agent (Workforce ▸ Agent) and on every team (Workforce ▸ Teams, Everyone included). It opens the AI assistant
  on that agent or team. A message to a team goes to the team's lead, who can hand parts to the team's members.
- **Teams in the AI assistant's menu**, under the agents, as "Team: <name>".
- **Agent and Human pages as cards**, with each one's avatar; the switch Cards | List is at the top, and a list row shows the
  avatar too.
- **A microphone in the chat box.** It shows how to speak into the box: hold Fn (Mac) or Alt+1 (Windows) with LahLah Voice, or
  Windows + H for Windows' own voice typing.

## [4.18.1] — 2026-12-30

### Fixed
- **CEO Update no longer tells the same thing twice.** A job now sees what every job told you in the last two days, not only what it told
  you itself, and gives it again only when something changed. The same sentence from two jobs is one entry.
- **The weekday beside a date is right.** "Mon 5 Jan" in a report of December 2026 is shown as "Tue 5 Jan", in CEO Update, in Execution and
  on your phone. The date stays as it is, and so do words in double quotes.

## [4.18.0] — 2026-12-30

Agents can work on your Claude or ChatGPT subscription, with no API key, as in TIA LahLah OPC.

### Added
- **AI subscriptions**, at the top of Settings ▸ AI models: Claude subscription (Claude Code) and ChatGPT subscription (Codex), each
  shown as Not installed, Not signed in or Ready, with the steps to install it and sign in on your computer, and Check again.
- **Runs on**, in the agent editor: an API key, the Claude subscription or the ChatGPT subscription. A subscription that is not ready on
  this computer cannot be picked, and the editor says what is missing.
- New agents can start on a subscription ("New agents run on"), and "Use this model for all AI agents" moves the agents you have.
- A run on a subscription gets the same instructions and the same tools as on an API key: hand-offs, the board, the planner, memory,
  the ontology and connectors. Its steps are recorded the same way, and a tool that changes something still asks you first.

### Changed
- The org chart and the agent list say what an agent really runs on, for example "Claude subscription · Claude Haiku 5.5".

### Good to know
- Usage counts towards that subscription's limits. API keys work as before.
- The app only starts Claude Code or Codex. It never reads, stores or shows your sign-in. The tools are offered to the program on
  `127.0.0.1` only, with a token for that one run; the prompt and the token are never on a command line.
- The program cannot run commands, search the web or change files. Stop ends it with everything it started, and a run is ended
  after 30 minutes.
- A program that is missing or signed out fails the run with one sentence that says what to do.
### Added
- **The AI assistant opens from the side too.** While its panel is closed, a strip with "AI assistant" stays at the right edge of the window; press it, or the button in the top bar, to open the panel

## [4.17.1] — 2026-12-30

### Fixed
- **A connected connector can be pressed again.** Under Ready to connect, a connector that was connected (Firecrawl, for one) showed only "Connected", with nothing to press. Its card now has **Change…**, to put in another API key or address, and **Disconnect**. The pencil and Delete on its card at the top of the page work as before

## [4.17.0] — 2026-12-30

### Added
- **Several companies in one app.** Press the company's name at the top of the sidebar (or **Companies…** on Company Profile) to add a company and to open another one. Each company has its own CEO, workforce, projects, tasks, memory, settings and API keys. One company is open at a time: the app starts again on the company you open, and only its agents and scheduled jobs run. A new company can take the AI model keys and default model of the open one, so you need not type them again. Removing a company moves its files to the folder “removed companies”; the first company cannot be removed
- **Company profile file.** Company Profile has **Export company profile…** and **Import company profile…**: the name, mission, vision, revenue model and about the business as one JSON file (`lahlah.company/1`), for LahLah OPC on another computer. Importing shows whose profile it is and changes nothing until you press Replace profile. A team file is accepted as well. To move the whole company (people, agents, projects, memory), use Settings ▸ Team file as before

## [4.16.1] — 2026-12-30

### Changed
- **A ready-made role is named by its role only**: "Finance", "Marketing", not "Finance (Ledger)". The name in brackets read as an
  agent that was already in the team. The new agent still starts with that name, and you can change it.
- **Sample companies are on Company Profile too.** With a team already in place, "Load a sample company…" was only at the end of
  Settings, under Team file. It asks before it replaces your team, as before.

- **Appointments, Today and Calendar are in the CEO section** of the sidebar, after CEO Notes: they are the CEO's own diary.
  Schedules keeps Scheduled jobs and Archive.

### Added
- **Revenue model** on Company Profile, after Vision: how the company earns. Every agent reads it before each task. Both sample
  companies have one.

### Fixed
- **A change that would not save on some Windows PCs.** Learners reported that they could not delete or update an agent or change
  the org chart. When a virus scanner or the search indexer held the team file for a moment, the save failed at once. The app now
  tries again for about a second and a half and then writes the file in place, and a save that still fails names the system's
  error code. Not reproduced on a Windows PC here: the cause was found by reading the code, and the fix is tested with a stand-in.

### Added
- **Terminate or Remove in the editor.** A box on the org chart opens the editor, which had no way to delete the member; that
  was only on the Agent and Human pages. The button asks once more before it deletes. The CEO cannot be removed.

## [4.16.0] — 2026-12-30

A workflow is drawn as a flowchart, and its executions show the workflow's own steps, as in TIA LahLah OPC.

### Added
- **Workflow as a flowchart.** The steps run from top to bottom, joined by a line that moves where the last run went. Decisions
  are diamonds; the other way out goes to a card at the right, and alerts are red and numbered. A sentence such as "If nobody
  wrote, use the web." in a numbered step is drawn as a decision.
- **The agent says which step it is at**, so an execution shows your own steps by name, with what came out of each. A step the agent
  did not report is marked "Not reported", never as done. Executions from before this version show one step.

### Changed
- The Execution tab names each run, with the first lines of what it said, the date and time with seconds, and "In progress" and "so far"
  while it runs. Stop is under the status. An open row has its steps as numbered boxes, four to a line.
- The status and the buttons Edit, Pause and Run now are above both tabs.

## [4.15.0] — 2026-12-30

CEO Update is about opportunities, risks and important schedules, as in TIA LahLah OPC.

### Added
- **Each thing is its own row.** The agent of a scheduled job names what in its report is for you, in one sentence each, and
  that sentence is the title of the row, with the tag Opportunity, Risk or Schedule. Before, every row had the name of the job as
  its title. A row opens to the whole report. Earlier reports are titled with their first finding.
- **What it tells me**, a setting of every scheduled job: everything it reports, only what you must act on, on your phone only,
  only problems, or nothing. A job set to "Nothing: Execution only" never appears in CEO Update.
- **Agentic workflows has an Execution view** beside the list: the runs of every workflow in one table, with a search and the
  filters With a result, All, Running and Failed.

### Changed
- The filters of CEO Update are All, Opportunities, Risks, Schedules and Tasks. A run that failed is under Risks.
- The same sentence from the same job is shown once in two days, and an agent is told what it has already reported.
- A scheduled job with nothing new no longer sends `[SILENT]` to your phone.

## [4.14.0] — 2026-12-29

WhatsApp on the Channels page, as in TIA LahLah OPC.

### Added
- **Channels: WhatsApp**, the second card after Telegram: one linked number that the agents you choose share. Press
  Connect, read the note, and scan the QR code with your phone (WhatsApp, Settings, Linked devices, Link a device).
- You write in your own chat with yourself on the linked number, or from another number that you allow. Nobody else
  who writes to the number is answered, and no other chat on the account is read.
- As with the shared bots: start a message with a name to choose the agent, the answer starts with that agent's name
  in bold, `/help`, `/new` and `/stop` work, a question is answered with `YES 1234` or `NO 1234`, and "Send the results
  of their scheduled jobs here" is off until you switch it on. Text only.
- **Read this before you link.** WhatsApp has no official way to do this for a personal account. LahLah OPC signs in
  as a linked device, like WhatsApp Web, through an unofficial library (Baileys 7.0.0-rc13). WhatsApp may restrict or
  block a number that uses one, so a spare number is safer than your main one. The connect window says so, and links
  nothing until you tick that you have read it.
- The library is built into the app, so nothing is downloaded when you link. The sign-in of the linked device is a
  folder in the app's data on your computer (`whatsapp/auth`), never in the team file or an export. Disconnect takes
  the computer off your account's linked devices and removes that folder.

### Changed
- The cards of Channels, Connectors and the skill library are three in a row in a wide window and two in a row when the
  page is narrow, for example with the AI assistant open. Before, three cards were squeezed and a status could drop
  under its name.

## [4.13.0] — 2026-12-29

The same Channels and Connectors as TIA LahLah OPC.

### Added
- **Channels: Matrix, Mattermost and Signal**, beside Telegram, Discord and Slack. Each is one bot that the agents you
  choose share, text only (spec section 28). You give a homeserver address and an access token (Matrix), a server
  address and a bot access token (Mattermost), or the bot's phone number (Signal, which needs `signal-cli` installed on
  the computer). What you type is kept in secure storage, never in the team file or a log.
- With a shared bot, start a message with a name to choose the agent ("Nova, what is on today?" or "@Nova …"). Without
  a name the last one answers, then the team's lead. The answer starts with the agent's name in bold on its own line.
  `/help` lists the agents, `/new` starts a new conversation, `/stop` stops the task.
- Details of a shared bot shows its pairing code, **Who can be reached there** with a tick per agent, and "Send the
  results of their scheduled jobs here", which is off until you switch it on.
- A box on the Channels page, **Not possible from a desk computer**: LINE, Microsoft Teams, Google Chat, Messenger,
  WeCom, Feishu, Zalo and SMS deliver messages only to a public web address, which a desk computer does not have.
- **Connectors: Exa, LahLah Post, Neon, Supabase and Apify** are ready to connect. Exa works without a key; the other
  four take a key or token of your own.

### Changed
- **Discord and Slack are now one shared bot each**, as in TIA LahLah OPC, and no longer one bot per agent. A bot you
  connected in an earlier version is kept: the paired one becomes the shared bot, for every agent that had one, with
  its token and its conversation. Other bots of the same service are disconnected here; they still exist in the service.
- A question from an agent on a shared bot is answered with a word and a four-digit code (`YES 1234` or `NO 1234`),
  not with buttons. Telegram keeps its buttons.
- A long answer through a shared bot is cut at the ends of lines, in parts of at most 2 000 characters for Discord and
  4 000 for the others.

### Not included
- **WhatsApp.** TIA LahLah OPC links WhatsApp through an unofficial library that it downloads when you link, and
  WhatsApp can block a number that uses one. LahLah OPC does not offer it yet.
- **Skills.** TIA LahLah OPC has no built-in skills to bring over; the 20 library skills here stay as they are.

## [4.12.1] — 2026-12-29

The Kopi sample company follows the course's case.

### Changed
- The first sample company is now **Kopi Kaki Co.**, the kopi startup of the course: the flagship at Tiong Bahru opens
  and Gula Melaka Cold Brew launches on 1 February 2027, with a campaign from 15 January to 14 February 2027.
- Its org chart has the CEO on top, two baristas who are people (Hui Min, Head Barista, and Faizal, Pop-up Barista) and
  Mia, the Chief of Staff, under the CEO, and three team leads under Mia: 19 members, 16 of them AI agents.
- It has three teams, each working in another way: **Social media marketing** (Hub & Spoke: Sasha with a researcher,
  three writers and an image creator), **Video production** (Kanban: Paco with a researcher, a scriptwriter, a
  voice-over artist and a reviewer, and Hui Min on camera) and **Business development** (A2A: Bella with corporate
  orders, pop-ups and customer care, and Faizal).
- Each team has a finished task, so you can see the three structures at once: under **Tasks ▸ Live team**, choose the
  task under "Task shown" to see a ring around the lead, the team's board with its cards, or a circle of peers. The page
  of that task (click it under **Tasks**) draws the same under "Who works on it".
- Its goals, four projects, tasks, ontology pages (with the ten compliance rules and the brand voice), memory, CEO
  notes, four skills, two connectors and three paused workflows (Morning brief, Weekly launch video, Weekly social
  posts) tell the same story. Drama Mama is as it was.

## [4.12.0] — 2026-12-29

A goal is work an agent does in rounds, and you decide after every round.

### Added
- AI assistant: a button at the right of the top bar (or Ctrl+J, ⌘J on a Mac) opens a panel beside the pages, where
  you chat with one of your agents from every page. Choose the agent at the top; the coordinator is first. An empty
  chat offers nine starters, which fill the box without sending. Enter sends and Shift+Enter makes a new line. While
  the agent works the panel shows the step it is at and a Stop button. The answer is drawn as Markdown. The chat is
  kept on this computer, not in the team file, and New chat empties it. In a window narrower than 1 000 the panel lies
  over the pages.
- CEO Goal, a new page. Open a goal to run it as a loop: Goal → Evaluate and plan → Approve → Act → Review. The agent
  you choose evaluates the goal and recommends a plan, then waits. You approve the plan or ask for changes. It does the
  next part, reports, and waits again. You continue with a comment, ask for a new plan, say the goal is reached, or stop
  it. The page keeps every step, and a plan or a report opens its run in Tasks.
- The sidebar's CEO Goal row counts the goals that wait for you: a plan to approve, a report to review, or a problem.
- Each round of a goal is an entry of CEO Update, titled "Goal: <name>".
- A new part of the sidebar, Workflows, with the page Agentic workflows: Agent onboarding first, then every scheduled
  job, each opening to its Workflow and Execution tabs. A workflow's row says Active or Paused.
- Clear sample data (Settings ▸ Team file). It removes a sample company and leaves a new, empty team, so you can try
  the other sample. Your own tasks, settings, API keys and default model stay.
- The sample companies have two goal loops that wait for you, three goals with a number and a date, projects with at
  least four tasks each, two connectors (switched off, at made-up addresses) and three paused workflows written as
  numbered steps. The first workflow has a finished run.

### Changed
- The sidebar has a CEO part: CEO Update, CEO Goal and CEO Notes. Company is Company Profile, Settings, Company Ontology
  and Company Memory. The order of the parts is Company, CEO, Workforce, Work, Schedules, Workflows, Plugins.
- Settings is the second row of Company. It no longer has a button at the foot of the sidebar.
- Goals are added, renamed, ticked as reached and removed on CEO Goal, not on the Company Profile page.
- Scheduled jobs (under Schedules) is where a job is made and timed. Its workflow opens under Workflows.
- A sample company's tasks belong to its projects, and a board card of a sample is tied to its task.

### Removed
- Lists. Work is grouped by project and by nothing else. The first time this version opens, each list becomes a
  project of the same name (or joins the project that already has that name), a task of the list that has no project
  gets that project, and an appointment just leaves its list. The task and appointment forms no longer ask for a list.
- An agent's planner tool no longer makes a list: a to-do it adds with a project goes into that project of the team.

## [4.11.1] — 2026-12-29

### Changed
- The top bar of the window is black with the title in light grey, in the light and the dark theme, on Windows and Mac.

## [4.11.0] — 2026-12-29

The app is a company, not a to-do list: work is Projects and Tasks, and time is Schedules.

### Added
- Connectors, Skills and Channels are cards, three in a row. A chat app's card has Details, which shows the agents connected to it. Projects and Agentic workflows have a Cards or List switch.
- Executions of a task. Each task row has "Executions" with their count. Open, it lists every time the task was run in
  the same table as a workflow (status, start, end, duration, steps), and an open row shows its steps as boxes.
- A task belongs to a project: the task form has Project, the row shows it, and the team's work on the task carries it.
- Tasks has the filters All tasks, Due today, Pinned tasks and Done.
- The Tasks list is newest first, and each task shows its status (To do, In progress, Failed, To review, Done), its
  assignee and its project. A click on a task opens its own page: the task as you gave it, the team that works on it
  drawn in its own shape, and the execution history. Edit is a button on the row and on the page.
- A project is assigned to a team, to one agent or to one person (Projects ▸ Assigned to). A task of that project can
  only be given to that team or its members; the Assign menus offer no one else.
- The sample companies fill every page: three goals, three projects with memory, six Company Ontology pages (Customers,
  Suppliers, Processes, Policies and two more), company and team memory, a Kanban team made by hand, six CEO notes in
  six colours, a connector, switched-off scheduled jobs, and five finished runs so CEO Update and Execution are not
  empty. The finished runs are added only when there is no run history. All names in a sample are made up.
- Tables in a Company Ontology page are shown as tables.

### Changed
- "To-do" is now "Task" on every page. The first view of Tasks is named Tasks.
- Tasks lists tasks only, and what you type there is always a task. Appointments are only under Schedules
  (Appointments, Today, Calendar, Archive), and what you type there is always an appointment.
- The form is for one kind: "Edit task" or "Edit appointment". One cannot be turned into the other.
- A list shows its tasks and its appointments under two headings.
- CEO Update: an entry opens in a panel docked beside the list, with a close button, not inside the list.

### Not built yet in this app
- Section 28 of the specification (more shared-bot channels) is still not built here.

## [4.10.0] — 2026-12-29

### Added
- Agent onboarding. An agent is taken on like a member of staff: it reads the company profile and goals, every page of
  the Company Ontology, what you told all agents and its own role, then answers CONFIRMED and says what it will do.
  "Agent onboarding" is the first row of the agentic workflows: five boxes, the agents with where each stands (Not
  onboarded, Onboarding…, Confirmed, Pages changed), an Onboard button for each and one for all that are owed, and an
  Execution tab with the onboarding runs. An onboarding run is not a CEO Update.
- Active or Stopped. Each agent's row shows Active in green or Stopped in red, with its onboarding beside it. A task
  started for a stopped agent fails at once and says how to give it work.
- Terminate. Deleting an agent is now Terminate: the app asks first, says what goes with the agent, and offers
  "Stop it instead". A person is still removed with "Remove".
- About the CEO, the first row of the Company Ontology: what your agents know about you, to read and edit. It is
  still your memory in the team file, not a page.
- Notion with a token, a ready-made connector: `npx -y @notionhq/notion-mcp-server` with `NOTION_TOKEN=` to fill in
  and a line on making an integration token. The Notion connector that signs in through the browser stays.

### Changed
- "Switched off" for an agent is now "Stopped" on the pages.

### Not built yet in this app
- Section 28 of the specification (Matrix, Mattermost and Signal as shared bots, the shared-bot rules for Discord and
  Slack, and the list of services that need a public web address) is still not built here.

## [4.9.0] — 2026-12-29

### Added
- CEO Notes is now a board of sticky notes in six colours. Drag a note where you want it, edit it where it is, search
  to dim the notes that do not match, and delete one with a single Undo. "Make it a task" still opens the new-task box.
- Company Ontology, under Company: the company described in pages (customers, suppliers, products and services,
  processes, policies, people and roles, glossary). "Add page" offers seven starters, Markdown files can be brought in,
  and all pages can be saved as Markdown files. Every agent sees the list of pages and can open or search them with
  `ontology_read` and `ontology_search`. Only you change the pages.
- Agentic workflows. A scheduled job opens as a workflow: boxes from top to bottom for the trigger, each numbered step
  of the instructions and the report, with the mark of the last run, Pause or Resume, and Run now. Its Execution tab
  lists that job's runs with counts, a search, and Stop on a running one.
- A run of a scheduled job records which job it belongs to, and "Run now" is recorded as such.

### Changed
- The Company section of the sidebar is now Company Profile, Company Ontology, Company Memory, CEO Update, CEO Notes.
- The top bar is the app's own: the colour of the window, the title in grey, and it follows the theme chosen in
  Settings and not the system's. On Windows the three window buttons take the same colours.
- Looks: Company Memory shows its four levels one under the other with a count beside each heading. CEO Update has one
  bar with the filter as a segmented control and the search. Execution shows who took the task with their avatar, the
  step marks as small squares, and each step as a tinted box with its number and state at the top.
- A CEO note is no longer pinned; a pin in an older team file is dropped when the file is read.

### Not built yet in this app
- Section 28 of the specification (Matrix, Mattermost and Signal as shared bots, and the shared-bot rules for Discord
  and Slack) is in `docs/WORKFORCE-SPEC.md` but is not built here yet.

## [4.8.0] — 2026-12-28

Includes everything listed for 4.7.1, which was not released.

### Added
- Memory in four levels. The company, a project, a team and each agent keep their own instructions and notes, and an
  agent reads them in that order before a task. The new Memory page, under Company, shows all four.
- Projects. Add a project with a name, what it is about and a memory of its own, and pick it for a task, a card or a
  scheduled job from the Project menu. The Projects page, under Work, lists each project's tasks, newest first, and
  "New task" starts one with the project chosen. An archived project keeps its memory and is off the menus.
- Goals, on the Company page under mission and vision: add, rename, tick as achieved or remove. A project names the
  goal it serves, and its agents are told which.
- CEO Update, under Company: every finished task and every report from a scheduled job, grouped by day, with filters
  for reports, tasks and problems, a search, and a count in the sidebar of today's entries you have not opened.
- CEO Notes, under Company: your own notebook. Add, search, edit, pin and delete notes, and turn one into a task. No
  agent reads them.
- Avatars. 12 robots for agents and 8 drawn people for people, chosen in the member's editor or left on Automatic. A
  person can use a photo, saved small in the team file.
- Execution shows each task as a row with its status, start, end, duration and steps. Open a row for the numbered
  steps, from "Task comes in" to the final answer, with the tools used and where it stopped.
- The live view draws a team the way it works: the lead in the middle for Hub & Spoke, a circle for A2A, and columns
  with sliding cards for Kanban.
- Agents can open a level of memory in full with `memory_read`, and save to the project or the team with `remember`
  in a task you gave yourself.
- The CEO is always a person. A new team starts with you as the CEO at the top, and a team file that has AI agents
  alone gains a member "You" with the agents below. An agent always reports to someone.
- Standing instructions. What you tell an agent to do from now on is kept apart from its notes and is never dropped to
  make room. Say "from now on…" or "remember that…" in a task or a chat and it is saved, even when the agent forgets to.
  Each entry shows who saved it and why.
- The handbook, in the CEO's editor: instructions and notes that every agent reads before each task.
- Agents learn from their work. After a task in which you corrected an agent, or one that took real work, it looks back
  once and may save an instruction or a skill of its own. History and Execution show this under the task as "Looking
  back". At most 10 a day per agent. Switch it off for one agent in its editor, or for all in Settings.
- "Its own memory and skills" in the agent's editor: add, change and delete entries, and open, change, lock or delete
  the skills it learned. The Skills page tags a learned skill with its agent and can lock it.
- Agents can now `forget` an entry, search their memory and past tasks with `recall`, and save a skill with
  `skill_save`. Each agent keeps a diary of its tasks on this computer, never in the team file.
- Ready-made connectors for Firecrawl, Notion, Canva, Stripe, Linear, Airtable, Hugging Face and Context7. Notion, Canva,
  Stripe, Linear and Airtable sign in in your browser. Firecrawl, Hugging Face and Context7 work without a key; for
  Firecrawl and Hugging Face you can add your own key or token to get more.

### Changed
- The sidebar follows two ladders: Company (Company, CEO Update, Memory, CEO Notes), Work (Projects, Tasks) and
  Workforce (Org Chart, Teams, Human, Agent), then Plugins and Schedules. "Company profile" is now "Company".
- Your to-do lists, which were called Projects, are now Lists. Nothing in them changed.
- A scheduled job run with "Run now" carries the job's name and project.
- A failed member in the live view is marked with a cross.
- Only your own words, in a task or a chat, can become a standing instruction, a handbook entry or a skill. In a run
  started by a webhook, a card or a scheduled job, an agent can save a plain note for itself only.
- An agent dropped at the top of the org chart now reports to the CEO. Only a person can be at the top.
- An agent's memory keeps up to 100 entries, of which up to 40 can be standing instructions.

### Removed
- "Start with AI agents only" is no longer offered. Older team files still open, with a CEO added at the top.
- DeepWiki is no longer one of the ready-made connectors, and the sample companies come without it. A DeepWiki
  connector you already added stays until you delete it on Connectors.
- Blender is no longer one of the ready-made connectors. A Blender connector you already added stays in your team.

## [4.7.0] — 2026-12-28

### Added
- Ready-made connectors: Gmail, Google Calendar, Google Drive, GitHub, Tavily, DeepWiki, REA and Blender. Press Connect,
  and the app asks for just what that one needs. Google needs a client of your own, made once for all three; the steps are
  in the app. Agents write email drafts; you send them. "Add your own" takes any other MCP server.
- Sign in to a connector in your browser. The app renews the sign-in by itself, and Sign out forgets it. It is encrypted
  on this computer, never in the team file, and only ever sent to the address it was made for.
- Connectors can be programs on your computer. The app starts one when an agent uses it, and stops it after 10 idle
  minutes and when you quit. Its command is one you chose or typed here; a team file you import cannot start anything.
- Execution, a new view on Tasks: one live log of every task, whoever or whatever started it, with a line for each start,
  tool, hand-off, note and result. Filter it by task, agent, running or failed, open a line for its full text, and copy
  the log. History has "Show its log".
- Every finished task is also kept as text on your computer, one file per day, without your keys. "Open log folder" on
  Execution shows them. Clearing the history leaves them, and the history itself now holds 500 runs instead of 200.
- Give a to-do to a team, an agent or a person. "Assign to" on its row starts it as a task, or as a card in Kanban. The row then says
  who is working on it, who did it, or that it failed, and opens its log. You tick the to-do off yourself.
- Teams, a new page under Workforce. Every department is a team at once; without departments it is each manager with
  everyone below. You can create your own teams too, with anyone in them. Each team has a lead and a structure of its own:
  Hub & Spoke, Kanban or A2A.
- Assign a task to a team. Its lead takes the task and works with that team only. Another structure for one task is a click,
  and "Make this the team's default" keeps it. "Assign to" on a to-do offers the same teams. A team of people gets
  its tasks as cards on the board.
- Assign a task to one agent alone, or to a person. "Assign to" lists the agents and the people under the teams. An agent
  gets the task straight away and cannot hand parts of it to anyone. A person gets a card on the board, and the task waits
  for them until the card is done.
- Every task shows who it was assigned to, when it started and ended, and how long it took, in Execution, History and the
  log files. The parts of a task show their times too.
- Responsibilities, a new field for people and agents. An agent's are part of its instructions. The sample companies have
  them filled in.
- A knowledge base for each agent: up to 30 texts you write or add from .txt and .md files. The agent sees their titles
  and opens or searches them when a task needs it. Its memory stays what it noted itself.
- Channels, a new page under Plugins: chat with an agent from your phone, in Telegram, Discord or Slack. Each agent gets a
  bot of its own, and the page shows the steps. It answers only you: you prove who you are with a code that works once. It
  goes on with the conversation, asks in the chat before it sends, changes or deletes something, and can send you the
  results of its scheduled jobs. new, stop and help work in every chat. It works while the app is open and the computer is
  awake. The bots' tokens are encrypted on this computer and never in the team file.
- A skills library: 20 ready-made skills, from research and email drafting to proposals and decision memos. "Add from library"
  on Skills adds one as your own copy. "Import a skill folder…" reads a folder with a SKILL.md. An agent with more than 5
  skills sees those by name and description, and opens one when a task needs it.
- Department, a new field for people and agents. Left empty, it is the manager's. The sample companies come with theirs.
- Agents ask before they act. A connector's tool that may send, change or delete something waits for your yes, and shows
  what it would send: allow it once, always allow that tool, or no. No answer in 10 minutes is a no.

### Changed
- Work is now called Tasks, as on the iPhone, and it starts with your to-dos: To-do, Live team, Board,
  Execution and History. To-Do and Pinned moved there from Schedules, as "All tasks" and "Pinned tasks". The app opens on
  the view you used last, and the sidebar shows how many to-dos are open.
- Hub & Spoke, Kanban and A2A on Tasks now belong to the team you pick. "Everyone" is the whole company and works as before. Your company
  file, its cards and your history open as they are.
- When a connector does not work, the message says what to do about it: a wrong address, a server of the old kind, a
  refused token, no answer in time. A task that meets a connector without its sign-in says so and carries on.
- The headings in the sidebar are larger and bolder, and each one folds. The app remembers which.
- A connector with more than 60 tools is offered to agents as a search and a call, so it no longer fills every request.

### Fixed
- What you folded in the sidebar is still folded after you quit and open the app again.
- Clear history keeps the finished parts of a task that is still running, and a long task is never dropped while it runs.

## [4.6.0] — 2026-12-27

### Added
- Human and Agent, two pages under Workforce in place of Team. Add people on one and AI agents on the other.
- Groups. Make your own on each page, for example Staff and Trainers under Human, and put members in them. Groups show
  in the sidebar, and the arrow next to Human or Agent hides them. Deleting a group keeps its members. The two sample
  companies come with groups.
- Scheduled jobs. Every agent's jobs in one list: create one, switch it on or off, change it, or run it now.

### Changed
- The sidebar has a Plugins section, with Connectors and Skills.
- Planner is now called Schedules. It starts with Scheduled jobs, then Appointments.
- Appointments replaces Upcoming and lists appointments only. To-dos with a later date are in To-Do and Calendar.

### Fixed
- Switching a scheduled job on, or changing its time, no longer makes it run at once for a time already past.

## [4.5.0] — 2026-12-27

### Added
- The flow of a task, as a picture. Each hand-over is one numbered line with an arrow: the task going out to an agent,
  and the answer coming back to the agent that asked, until the first agent gives you the answer.
- On the live team, the line to an agent turns green when it has finished and points back to whoever asked. While an
  agent goes through its team's answers it says so.
- Two sample companies to explore: Kopi Kakis, a coffee brand with people and AI agents, and Drama Mama, a micro
  drama studio with 16 AI agents. They replace Sunrise Bakes. With a team already in place, load one from Settings ▸
  Team file (it warns you first, because it replaces your team).

### Changed
- Runs is now part of Work. Choose Live team to watch a task, or History to look back at every task and show any of
  them on the live team again. "Every step in detail" still has the full record.

### Fixed
- The activity list kept its order wrong when a member had been renamed since the task ran.

## [4.4.0] — 2026-12-27

### Added
- A Company section at the top of the sidebar, above Workforce. Company profile holds the company name, mission,
  vision and "About the business". Vision is new. Every agent reads all of it before each task.

### Changed
- Claude Haiku 5.5 is the default model for new agents, and the first of the Claude choices. Agents you already
  have keep their model. To move them, use Settings ▸ AI models ▸ "Use this model for all AI agents".
- Settings opens on AI models (API keys and the default model), then the theme. The company details moved to
  Company profile.

## [4.3.1] — 2026-12-27

### Added
- LahLah OPC for Mac is now this same app, so Windows and Mac have the same screens and the same steps. One
  download for Apple silicon and Intel, macOS 13 or newer, signed and notarized by Apple. It keeps its data in its own
  folder: see "Moving from the earlier Mac app" in the README.
- The version is shown at the bottom of the sidebar, for example "Version 4.3.1 for Windows".

## [4.3.0] — 2026-12-27

### Added
- Live team on the Work screen: every member is on the floor in org chart order, and you see who is working,
  who is waiting for whom, and tasks and answers travelling between them. Below it, the task is shown as
  numbered steps; click a step or a member to read what they wrote. "Live activity" lists what happened and
  when. "List" (or "Board" in Kanban) shows the earlier view.
- The org chart is built on the chart itself, with as many layers as you like. Drag "AI agent", "Human" or a
  ready-made role onto a box to add it there. Drag the + under a box to another box to draw the line between
  them. Click the + to add someone new or move someone already on the team, without dragging.
- Drag a connector onto an agent to let it use that connector. An agent's box shows its connectors.

### Changed
- The strip for the top of the chart is always shown, and the chart scrolls by itself so the chips stay in reach.
- The chart no longer moves under the pointer when a drag starts while an error is shown.

## [4.2.0] — 2026-12-27

### Added
- Settings ▸ AI models replaces "Model providers". Claude, OpenAI and DeepSeek are shown open, each with
  its key status, the API key field with Save and Remove, a "Get a key" link to the provider's key page
  and a "Test key" button that says in plain words whether the key works.
- Default model for new agents: choose a provider and one of its models. A blank new agent, an agent from
  a template, the company team and the sample company all start on it. It is kept on this PC, not in the
  team file. Until you choose, new agents start on Claude Opus 5.6 as before.
- "Use this model for all AI agents": after a confirmation that says how many agents change, from which
  models and to which, every AI agent moves to the default model with its effort reset. Humans are never
  changed.

### Changed
- GLM, Kimi and OpenRouter are under "More providers" and work as before. The base URL of Claude, OpenAI
  and DeepSeek is under "Advanced".
- "Test key" saves a key you have just typed before it tests it.
- Messages about a missing or refused key now point to Settings ▸ AI models.

## [4.1.0] — 2026-12-26

### Added
- Model choices in the agent editor, one click each: Claude Opus 5.6, Sonnet 5.6, Haiku 5.5 and Fable 5.2;
  GPT-6.2 Sol, GPT-6.3 Astra, GPT-6.1 Terra and GPT-6 Luna; DeepSeek V4.1 Flash (1214) and V4 Pro. "Load
  models" and a typed id still work for every provider.
- Soul: each agent has a soul.md for its character, values and voice, with Import and Export.
- Memory: each agent keeps notes between tasks with a new `remember` tool. You can read, add, delete and
  clear them in the editor.
- About the business in Settings ▸ Company. Every agent reads it, so its strategy, research, product and
  customer work fits your company.
- A company team to start from: Atlas (Chief of Staff) leading Oracle (Strategy), Nova (Market Research),
  Forge (Product Development) and Echo (Customer Service). Start with you as CEO at the top, or with AI
  agents only.
- "Load a sample company": Sunrise Bakes, a made-up bakery with a team, a business profile, a skill, a
  connector, board cards, projects and to-dos, for learning the app before you build your own. It never
  changes a planner that already has items.
- "Add from a template" on the Team screen: eight ready-made roles, also Marketing, Sales and Finance.
- Agents can file a to-do or appointment under a project, and see each item's project.

### Changed
- The planner's Lists are now called Projects.
- The three-member starter team is replaced by the company team.

## [4.0.0] — 2026-12-24

The first Windows release under the name **LahLah OPC** (One Person Company).

### Added
- Workforce: a team of AI agents and humans with an org chart. Drag a member onto another to change who
  it reports to.
- Member editor: identity, instructions, model, tools, skills, schedules, webhooks and contact.
- Work screen with three collaboration modes: Hub & Spoke, Kanban (drag cards between columns) and A2A.
- Runs history with each run's steps and the runs it handed off to, nested.
- Model providers with your own API key: Claude, OpenAI, DeepSeek, GLM, Kimi and OpenRouter, each with an
  optional base URL and "Load models".
- Connectors: remote MCP servers (Streamable HTTP) as agent tools, with a Test button.
- Skills: reusable instructions you switch on per agent.
- Schedules (interval, daily, weekly, cron) and webhooks (outgoing with an HMAC signature, incoming on
  127.0.0.1 with a bearer secret).
- Agents can read the planner and add to-dos and appointments.
- Export and import of the team file (`workforce.json`), shared with the iPhone, iPad, Mac and Android
  editions. A starter team of a coordinator, a researcher and a writer.
- The app stays in the tray when its window is closed, with Open and Quit, and a setting to turn this off.
- A consent question before the first model call, and "Report a problem with this answer" on every answer.
- About links: Privacy, Terms and Tertiary Infotech Academy.

- The planner: to-dos, appointments, lists, a calendar, reminders, and backup to a file.
- Installer `LahLah-OPC-Setup.exe` (Windows 10 and 11, 64-bit, per-user, not code-signed), built by GitHub
  Actions. Data is kept in `%APPDATA%\LahLah OPC`.

### Security
- API keys, connector tokens and webhook secrets are encrypted with Windows secure storage and are never
  sent to the window, the team file, an export or a log.
- The window is sandboxed, has no network access of its own and can open only `https` links.
