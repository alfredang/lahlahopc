# LahLah OPC for Windows and Mac

**LahLah OPC** helps you run a One Person Company: you, plus a team of AI agents that plan, research,
write and hand work to each other. You set up the team as an org chart, give it a task, and watch each
hand-off. It also keeps the LahLah planner (tasks, appointments, calendar) that the agents can read and
add to.

**Key features**

- **Company**: your mission, vision and business in one place, read by every agent before each task.
- **AI assistant**: a panel beside every page where you chat with one of your agents. Open it from the top bar, from the strip at the right edge of the window, or with Ctrl+J (⌘J on a Mac). Press **Chat** on an agent or on a team to talk to that one; a microphone in the box shows how to speak instead of typing.
- **Files and folders in the chat**: attach a file or a folder with **+**, and the agent reads it and saves its work there.
- **Agents that make things**: with a folder attached an agent builds a website, a PowerPoint deck, a picture for a social media post and
  a short video, saves each in your folder and opens it for you when you ask. All of it is made on your computer.
- **A group chat**: choose **New group chat…** in the AI assistant, tick the agents, and see what each one answered.
- **Skills from skills.sh**: on the Skills page, by asking an agent, or by pasting an `npx skills add …` line into the chat box, add a
  skill from a public GitHub repository. Only its text is read, and nothing in the repository is run. A pasted line is added by the
  app itself for the agent you are chatting with: you are asked first, and no model is called.
- **CEO Goals**: give a goal to an agent. It evaluates the goal and recommends a plan, you approve, it acts and reports, and you review. After every round it waits for you.
- **CEO Update**: what your agents finished and reported, newest first, with a count of what you have not opened.
- **Memory in four levels**: the company, a project, a team and each agent keep their own instructions, facts, preferences and commitments. You set when old entries are deleted, and what is kept for good.
- **Live team view**: watch your agents work, hand tasks to each other and bring the answers back, drawn the way the
  team works: a hub, a circle or a board.
- **Org Chart** you build by dragging, with as many layers as you like: add agents, draw the lines and give out connectors on the chart.
- **See the company by department**: the org chart opens level by level, with **Expand All** and **Collapse All**.
- **People and AI agents, with you as the CEO.** Start from a ready-made company team, load
  a sample company to explore (a coffee brand or a micro drama studio), or start from scratch.
- **Goals, projects and tasks**: a project serves a company goal, and a task can belong to a project.
- **Prompt Library**: the prompts you use again and again, as templates with blanks. Fill one in and send it as a task.
- **CEO Notes**: your own board of sticky notes, which no agent reads. Turn a note into a task when it is ready.
- **Company Ontology**: the company in pages that every agent can open. An agent can read the email and the files you
  choose, read only, and propose pages; nothing enters the ontology until you accept it.
- **Agent onboarding**: an agent reads the company before it works and confirms what it will do. Each agent is Active or Stopped.
- **Ontology re-training**: every month each agent goes through the Company Ontology again, and one that missed it is flagged on its page.
- **Routines, webhooks and a calendar**, so agents work on a timetable or when another app calls.
- **Teams**: your departments, or teams you make, each with its own way of working: Hub & Spoke, Kanban or agent to
  agent (A2A). Click a team to see its structure as a picture, with each member's name, role and model.
- **Search** for an agent or a person by name, role, department, badge or AI model.
- **Your choice of model per agent**: Claude (Haiku 5.5 by default, Opus, Sonnet, Fable), OpenAI (GPT-6.3 Astra, 6.2 Sol,
  6.1 Terra, 6 Luna), DeepSeek V4.1 Flash, and GLM, Kimi, MiniMax or OpenRouter.
- **Set up the AI in a minute**: in **AI Providers** choose one of nine cards (a Claude or OpenAI subscription, or an API key
  of Claude, OpenAI, DeepSeek, Kimi, GLM, MiniMax or OpenRouter), connect it, and press the model you want.
- **Know what the agents cost**: **AI Providers** shows the tokens used and an estimate of the API key cost.
- **Or no API key at all**: an agent can work on your Claude or OpenAI (ChatGPT) subscription, through Claude Code or Codex on your
  computer ([how](#use-your-claude-or-openai-subscription)).
- **A persona and a memory for every agent**, each a file you can export and import (`soul.md`, `instruction.md`, `memory.md`), plus an allow list of skills and tools (MCP connectors) with a switch for each.
- **An agent's page in six groups**: Profile, AI Model, Memory, Tools & Skills, Channels and Routines, with 14 conversational styles and a chart of the tokens it used.
- **Default tools and skills for every agent** (Gmail, Google Calendar and Firecrawl to start with), and a **Badge ID** for each agent, from A0001, that is never given twice.
- **Agents that learn from their work**: tell an agent once how you like things and it keeps it as a standing
  instruction. After a task it looks back and may write down a skill of its own. You read, change and lock all of it.

<p>
  <a href="https://github.com/alfredang/lahlahopc/releases/latest/download/LahLah-OPC-Setup.exe">
    <img src="https://img.shields.io/badge/Download%20for%20Windows-LahLah--OPC--Setup.exe-E8743B?style=for-the-badge&logo=windows&logoColor=white" alt="Download for Windows" height="44">
  </a>
  <a href="https://github.com/alfredang/lahlahopc/releases/latest/download/LahLah-OPC.dmg">
    <img src="https://img.shields.io/badge/Download%20for%20Mac-LahLah--OPC.dmg-2C2C2C?style=for-the-badge&logo=apple&logoColor=white" alt="Download for Mac" height="44">
  </a>
</p>

**[Download for Windows](https://github.com/alfredang/lahlahopc/releases/latest/download/LahLah-OPC-Setup.exe)**
· Windows 10 or 11, 64-bit · version 4.35.0

**[Download for Mac](https://github.com/alfredang/lahlahopc/releases/latest/download/LahLah-OPC.dmg)**
· macOS 13 or newer, Apple silicon and Intel · version 4.35.0

From version 4.21.0 the app updates itself: it downloads a newer version in the background, says "New version … is available" and shows **Restart to update**
(at the foot of the side bar and in Company Setting ▸ About). An older version is updated once by hand: download it again with the buttons above; your data is kept.
The version you have is at the foot of the side bar and in Company Setting ▸ About.

It is the same app on both. The version you have is at the bottom of the sidebar.

![The org chart with the company team: You as CEO, Atlas the chief of staff, and Oracle, Nova, Forge and Echo](screenshot.png)

![The live team at work: Nova is working while Atlas waits, and the flow of the task is below](docs/live-team.png)

![The flow of a task: you give Atlas the task, Atlas asks Nova, Nova reports back to Atlas, and Atlas gives you the answer](docs/task-flow.png)

## Installing on Windows

1. Download `LahLah-OPC-Setup.exe` with the button above and run it. It installs for your Windows user
   only and needs no administrator rights.
2. **Your browser and Windows will warn you.** The installer is not code-signed yet, so they cannot check who
   made it. Continue only if you downloaded it with the button above or from this repository's Releases page.
   - **Edge** says the file "isn't commonly downloaded". Open **Downloads**, point at the file, choose
     **…** ▸ **Keep**, then **Show more** ▸ **Keep anyway**.
   - **Windows** may then say "Windows protected your PC". Choose **More info**, then **Run anyway**.
   - If there is no **Run anyway**, the PC is probably managed by a company or school. Ask its IT team to allow
     the app.
3. Open **LahLah OPC** from the Start menu or the desktop shortcut.

To remove it, use **Settings ▸ Apps ▸ Installed apps** in Windows. Your team and planner are kept in
`%APPDATA%\LahLah OPC` unless you delete that folder.

## Installing on a Mac

1. Download `LahLah-OPC.dmg` with the button above and open it.
2. If an earlier LahLah OPC is open, quit it first (**LahLah OPC ▸ Quit**).
3. Drag **LahLah OPC** onto **Applications**, then open it from there. It is signed and notarized by Apple, so macOS
   only asks you to confirm that it came from the internet.

To remove it, move it from **Applications** to the Bin. Your team and planner are kept in
`~/Library/Application Support/LahLah OPC` unless you delete that folder.

### Moving from the earlier Mac app

Versions up to 4.2 for Mac were a different app that kept its data somewhere else and synced with iCloud. This one starts
empty and does not sync with iCloud. **Before you replace it**, open the earlier app and choose **Team & Agents ▸ Settings ▸ Export team file**,
then in this app import that file in **Settings**. Tasks and appointments do not move. Already replaced
it? Your earlier data is still on the Mac: install
[version 4.2](https://github.com/alfredang/tialahlahopc/releases/tag/v4.2) again to open and export it.

## Use your Claude or OpenAI subscription

An agent can work on a subscription you already pay for, with no API key. LahLah OPC starts the subscription's own program on your
computer, **Claude Code** for a Claude subscription or **Codex** for an OpenAI subscription (your ChatGPT plan), and that program talks to the model.
API keys still work, and you can mix them: one agent on a subscription, another on a key.

**1. Install the program and sign in.**

| | Windows (PowerShell) | Mac (Terminal) |
|---|---|---|
| Claude subscription | `irm https://claude.ai/install.ps1 \| iex` then `claude auth login` | `curl -fsSL https://claude.ai/install.sh \| bash` then `claude auth login` |
| OpenAI subscription | `npm install -g @openai/codex` then `codex login` (needs [Node.js](https://nodejs.org)) | `npm install -g @openai/codex` then `codex login` |

Sign in with the account that has the subscription, then open a new terminal window so the program is found. Once the program is
installed you can also sign in from the app: **Sign in with ChatGPT** or **Sign in with Claude** on the card.

**2. Check it in LahLah OPC.** Open **AI Providers** and press the card **Claude subscription** or **OpenAI subscription**. It shows
*Not installed*, *Not signed in* or *Signed in* (with the plan's name when the program gives it), with these same steps. Press
**Check again** after you install or sign in.

**3. Press the model you want.** New agents then run on it; **Use for all AI agents…** moves the agents you have. One agent can have its
own: set **Powered by** in its editor. The cards of the org chart and the agent list say what each agent runs on.

**4. Optional: let it use the shell.** By default the program can only use the team's tools. **Company Setting ▸ Agents ▸
Agents on a subscription may use the shell and edit files** lets it run commands and change files on this computer without asking.
Leave it off unless you want that.

What to know:

- **Usage counts towards that subscription's limits**, as if you had used Claude Code or Codex yourself. When the plan's limit is
  reached, the run fails and says so.
- **The app never reads, stores or shows your sign-in.** It only starts the program. The settings page learns whether you are signed
  in, and the plan's name, by asking the program.
- The agent gets the same instructions and the same tools as on an API key: hand-offs, the board, the planner, memory, the
  ontology and its connectors. A connector tool that changes something still asks you first. The tools are offered on an address of
  your computer only (`127.0.0.1`), with a token made for that one run, and the address closes when the run ends.
- The program cannot run commands, search the web or change files, and it does not read your own Claude Code or Codex settings.
- **Stop** ends the program and everything it started. A run is ended after 30 minutes.
- A subscription works on the computer where the program is installed. On a phone, the same agent runs on its model with an API key.

## What it does

- **Team and org chart.** Members are AI agents or humans. The CEO at the top is always a person, and only a person
  changes the chart: an agent reports to someone and has no tool to add, remove or move a member. Each agent has a role, a
  soul, instructions, a model, tools, skills, a memory, schedules and webhooks. "Add from a template" adds
  a ready-made role: Chief of Staff, Strategy, Market Research, Product Development, Customer Service,
  Marketing, Sales or Finance.
- **Soul and memory.** An agent's soul.md says who it is: its character, values and voice. Import or
  export it as a file. Its memory has four tabs: **Instructions**, which are what you told it to do from now on, and
  **Facts**, **Preferences** and **Commitments**, which it keeps as background. Each entry shows who saved it and why, and you can add, change and delete them in
  the agent's editor. Say "from now on…" or "remember that…" in a task or a chat and it is kept as an instruction.
  Text from a webhook, a card or a scheduled job can only become a plain note.
- **An agent's page.** The editor has six tabs. **Profile**: name, picture, Persona (soul.md), System prompt (instruction.md),
  conversational style (Default, Helpful, Concise, Technical, Creative, Teacher, Kawaii, Catgirl, Shakespeare, Surfer, Noir, Uwu,
  Philosopher, Hype) and voice (GPT-Live is saved with the agent; nothing speaks with it yet). **AI Model**: the model, the knowledge
  base, Usage (tokens a day for the last 14 days, for this agent or all agents, and a pie by agent, counted on this computer) and
  Providers. **Memory**: the switch Learns from its work with what the agent learnt by itself, Agent memory, Rules for this
  memory and Project memory. The company's memory is on Company ▸ Company Memory. **Tools & Skills**: Connected tools and
  Skills. **Channels**: each chat service, Connected or Not connected. **Routines**: the agent's schedules.
- **A memory that stays small.** Once a day an agent reads each memory (the company's, each project's, each team's and each
  agent's own) and takes out what is out of date, repeated or too small to matter. Instructions and kept entries are never
  touched, and never more than half goes at once. **Company Memory ▸ Memory rules** has the switch, **Tidy now**, and
  **What the tidy took out** for the last 30 days, each entry with **Put back**. An agent also looks back on a task that
  failed after 3 tools or more, and saves one lesson when there is one.
- **AGENTS.md for each agent.** An agent's own memory is also its own file, `agents/<agent id>/AGENTS.md` in the app's
  data folder: change the file and the memory follows (**Show AGENTS.md** in Agent memory). The switch **Use its own
  memory** turns an agent's own memory off without deleting it, and **Delete all memory** empties it after asking.
- **Allow list.** Connected tools and Skills in an agent's editor show what this agent may use, with a switch on every line. One that is
  switched off keeps its place and its account, and the agent cannot use it. **Add to the list** has everything else.
- **Company defaults.** **Company Setting ▸ Agents ▸ Default tools and skills** is what every agent has, switched on:
  Gmail, Google Calendar and Firecrawl to start with. A default says **Company default** on an agent's list and can be
  switched off there. The switch **Use the connectors of its AI account**, first in Tools & Skills, keeps an agent to
  what you connected in the app when it is off.
- **Badge ID.** Each agent has a badge, `A0001` and up, on its card and in its Profile. A deleted agent has resigned: its
  number is not used again, and **Resigned agents** in Company Setting ▸ Agents lists it.
- **Handbook.** The CEO's editor has the handbook: instructions, facts, preferences and commitments that hold for every agent. Each agent reads
  it before its own instructions, and what you say in a task still wins.
- **Agents that learn.** After a task in which you corrected an agent, or one that took real work, the agent looks back
  at it once and may save an instruction or a skill of its own (up to 15 per agent). Learned skills are listed in the
  agent's editor and tagged on the Skills page, and you can open, change, lock or delete each one. A locked skill, or
  one you wrote, cannot be changed by an agent. Each agent also keeps a diary of its tasks on this computer. Switch
  learning off for one agent in its editor, or for all in Settings. History and Execution show a look back under its
  task, and it is not counted as a task.
- **Responsibilities and knowledge base.** Say what each person and agent answers for. Give an agent texts to look things
  up in, such as a price list or a policy: it sees the titles and opens or searches a text when it needs it.
- **Company.** Write the company name, mission, vision, revenue model (how the company earns: what it charges for, who
  pays and how often) and what the business does once, on the Company page at the top of the sidebar (Company Profile).
  Every agent reads it before each task.
- **Several companies.** One app can hold more than one company, each with its own CEO, workforce, projects, tasks,
  memory, settings and API keys. Choose one from the menu under the company's name at the top of the sidebar; **Add or
  manage companies…** there, or **Companies…** on Company Profile, adds and removes them. The menu also has the **sample
  companies**, Kopi Kaki Co. and Drama Mama: choose one and it opens already filled, and your own company stays as it is. One company is open at a time: the app starts again on the one you open, and only
  its agents and scheduled jobs run. A removed company's files are kept in the folder "removed companies".
- **Company profile file.** **Export company profile…** on Company Profile saves the name, mission, vision, revenue
  model and about the business as one JSON file; **Import company profile…** in LahLah OPC on another computer puts it
  there after you confirm. The file holds no people, agents, tasks or keys. The whole company moves with the team file.
- **The sidebar.** Company: Company Profile, Company Ontology, Company Memory, AI Providers and Company Setting. CEO: CEO Update, CEO Goals,
  your diary (CEO Appointments and CEO Calendar), Prompt Library and CEO Notes. Workforce is who does the work: Org Chart, Teams, Human and Agent. Work is what is done: Projects, Tasks
  and Archive. Then Routines (Scheduled Jobs), Workflows (Agentic Workflows) and
  Plugins (Connectors, Skills, Channels). There are no lists: work is grouped by project. Lists from an earlier version
  become projects of the same name the first time the app opens.
- **Theme** (the sun or moon in the top bar, or Company Setting ▸ General). Dark, Light or System (the same as the computer), for every company in the app. A new installation starts in Light.
- **AI assistant** (the button at the right of the top bar, or Ctrl+J, ⌘J on a Mac). A panel opens at the right of the
  window and stays there while you move between pages. Drag its left edge to make it wider or narrower; the width is remembered. Choose which agent answers; it uses its tools and can ask its
  team. Pick a starter or type your own message: Enter sends, Shift+Enter makes a new line, and Stop ends a run. Each
  message is a run you can find under Tasks ▸ History; it is not an entry of CEO Update. The chat is kept on this
  computer only, and **New chat** empties it. Nothing is sent before you accept the AI data notice.
- **Files and folders in the chat.** Press **+** at the left of the chat box and choose **Files and photos…** or
  **Folder…**, drop them on the panel, or paste a picture. The agent, and every agent it hands work to, can then read
  text, code, tables, PDF, Word, PowerPoint, Excel and pictures, and with a folder attached it saves its results in that
  folder. It sees nothing else on your computer, and it asks you before it replaces a file of yours. What the agent
  reads goes to the AI provider it works with. Up to 20 at a time, 50 MB a file; **New chat** takes them off.
- **CEO Goals** (under CEO). Add the goals the company wants to reach, rename them, tick one as reached or remove it. A
  project names the goal it serves, and its agents are told which. Open a goal to run it as a loop with an agent you
  choose: **Goal → Evaluate and plan → Approve → Act → Review**. The agent evaluates the goal and recommends a plan, and
  waits. You approve the plan or ask for changes. It then does the next part with its tools and its team, reports, and
  waits again. You continue with a comment, ask for a new plan, or say the goal is reached. Nothing runs between rounds
  without you. The sidebar counts the goals that wait for you, and each round is an entry of CEO Update. A moving picture
  at the top shows the loop with an example, and follows the goal you open. Pause or hide it when you like.
- **Projects** (under Work). A project has a name, the goal it serves, what it is about and a memory of its own. The
  page lists each project's tasks, newest first, with their state, and "New task" starts one with the project chosen.
  Pick a project for a task, a card or a scheduled job from the Project menu. An archived project keeps its memory and
  is off the menus. Projects are shown as cards, three in a row, or as a list: the Cards or List switch is remembered.
- **Memory** (under Company). One page with the four levels: the company's handbook, each project, each team and each
  agent. An agent reads them in that order before a task, and what you say in the task still wins. In a task you gave
  yourself, an agent can save to the project or the team with `remember`; text from a webhook, a card or a scheduled
  job can only become a note of the agent's own. `memory_read` lets an agent open a level in full.
  **Memory rules** at the top say after how long facts, preferences and commitments are deleted (6 months until you change
  it, or never) and hold your own rules in words, which every agent reads. An agent can have rules of its own. Press **Keep**
  on an entry and it stays: no agent can change it. Instructions are never deleted because of their age.
- **CEO Update** (under CEO). What matters to you, grouped by day with today open. The agent of a scheduled job names
  each opportunity, risk and important schedule in its report in one sentence, and each is a row of its own; the answers to
  your tasks are there too. Show all, opportunities, risks, schedules or tasks, search by words, and open a row for the
  whole report and a link to its task. **What it tells me**, in the job's editor, says how much of a job appears here, down
  to nothing. The sidebar counts today's entries you have not opened; that is kept on this computer only.
  From the next version a report is one point for each thing (what, when it is due, who does what), and a point that comes from an
  email ends with a link that opens that email in Gmail (spec section 53).
- **CEO Notes** (under Company). A board of sticky notes in six colours: add, drag, edit in place, search, and delete
  with one Undo. "Make it a task" opens the new-task box with the note as its text. Notes are saved in the team file,
  are never put in a prompt, and no agent has a tool that reads them.
- **Company Ontology** (under Company). The company in pages of plain text: it shows ten default pages from
  the start (Business, Customers, Suppliers, Products and Services, Processes, Rules, Policies, Systems, People and Roles,
  Glossary), each with headings to fill in, and you can add your own. A default page reaches your agents once you save it. Bring in `.txt` or `.md` files or save all pages as files. Every agent sees the list of
  pages in its prompt and opens or searches them with `ontology_read` and `ontology_search`. Only you change them.
  Its first row, About the CEO, is what your agents know about you.
- **Avatars.** Every member has a face: one of 12 robots for an agent and one of 8 drawn people for a person, chosen in
  the member's editor or left on Automatic. A person can use a photo instead, which is cut to a small square and saved
  in the team file. All drawings are the app's own.
- **Human and Agent.** Two pages under Workforce: add people on Human and AI agents on Agent. On each, make your own
  groups, such as Staff and Trainers, and put members in them. Your groups show in the sidebar.
- **Reporting lines.** Drag a member onto another in the Org Chart to change who it
  reports to, or set "Reports to" in the editor. A loop is refused with the reason.
- **Teams.** Give a task to Everyone or to one team. Each department on the org chart is a team at once (set Department in
  the member editor; left empty, it is the manager's), and you can create your own. A team has a lead, who gets its tasks,
  and works with its own members only. A team of people gets its tasks as cards on the board.
- **Three structures.** Each team has one as its default, and you can pick another for a single task.
  - *Hub & Spoke*: the lead takes the task and hands parts of it to the team. For Everyone, the coordinator hands them to
    its direct reports.
  - *Kanban*: the task becomes a card. The lead assigns it, agents pick up their cards, and
    finished cards wait in Review for you. Drag cards between columns.
  - *A2A*: you pick the agent, and every agent on the team can message any other.
    Messages follow the open [A2A protocol](https://github.com/a2aproject/a2a) 1.0: one conversation per task, and an
    agent can ask back. An agent made with other software can join (**Powered by ▸ Outside agent (A2A)**), and other
    programs on your computer can reach your A2A teams, with an access token, when you turn it on in Company Setting.
- **Tasks.** Your tasks and your team's work on them, on one page. A task belongs to a project. Tick it off yourself,
  or choose "Assign to" on its row, which then says who is working on it and who did it. A task goes to a team, to one
  agent alone, or to a person, who gets it as a card on the board. **Executions** on the row lists every time the task
  was run, with its steps, in the same table as a scheduled workflow. Appointments are not here: they are under
  CEO, in CEO Appointments.
- **Sample companies.** Kopi Kaki Co. and Drama Mama fill every page (goals with two loops that wait for you, projects
  and their tasks, Company Ontology with customers, suppliers, processes and policies, memory, CEO notes, a team,
  skills, connectors, agentic workflows and finished runs), so you can see what each page is for before you build your
  own. Kopi Kaki Co. follows the course's case: a kopi startup whose flagship opens on 1 February 2027, with the CEO, two
  baristas who are people, and three teams of AI agents that each work in another way (Social media marketing as Hub &
  Spoke, Video production as Kanban, Business development as A2A). Each team has a finished task, so **Tasks ▸ Live
  team** draws a ring, a board and a circle. Every name in them is made up, the connectors are switched off and the
  workflows are paused. Load one from the **Sample companies** card on Company Profile (or Company Setting ▸ Data).
  **Company Setting ▸ Data ▸ Clear sample data** removes the sample and leaves a new, empty team,
  so you can try the other one; your own tasks, settings and API keys stay.
- **Live team** (a view of Tasks). The floor is drawn the way the task ran: the org chart for Everyone, the lead in the
  middle with a spoke to each member for Hub & Spoke, a circle for A2A, and the board's columns with cards that slide
  for Kanban. With "Reduce motion" on, nothing moves and the states still show.
- **Execution** (a view of Tasks). A table of every task on this computer: status, who it was assigned to, start, end,
  duration and a mark per step. Show all, running, completed or failed, and search. Open a row to see the task as
  numbered steps, from "Task comes in" through each hand-off and answer to the final answer, with the tools each step
  used and where it stopped. The live log is below: pick a task or an agent and copy the log as text.
  Every finished task is also written to a text file per day, without your keys: press "Open log folder". The app never
  deletes these files; you can.
- **History** (a view of Tasks). Every task shows how it moved through the team: who asked whom, and each answer
  coming back. Open "Every step in detail" for the full record. A failed task shows its error.
- **Your own model provider.** Claude, OpenAI, DeepSeek, GLM, Kimi, MiniMax or OpenRouter, each with your own API
  key and an optional base URL. The current Claude, OpenAI and DeepSeek models are one click each, and
  "Load models" lists everything your key can use.
- **Connectors** (under Plugins). Ready to connect is in groups: Google (Gmail, Google Calendar, Google Drive), Microsoft
  (Microsoft 365, Microsoft Outlook, Microsoft SharePoint), Communication (Resend, LahLah Post, LahLah Card, LahLah Voice), Productivity (Linear,
  Jira, ClickUp, Asana, Todoist), Documents and files (Notion, Airtable, Confluence, Box, Dropbox, PandaDoc), Design (Canva,
  Higgsfield, LahLah Drama, LahLah Video), Payments (Stripe, Shopify, Plaid), Research and web (Firecrawl, Exa, Tavily, Apify,
  Context7, Hugging Face), Developer and data (GitHub, Neon, Supabase) and Other (REA and your own). LahLah Voice, LahLah Drama
  and LahLah Video are apps of their own: the card's Download button opens the download page. Some services must allow the app
  first, and the card says so. You
  can add any remote MCP server (Streamable HTTP) or a program on your computer. Sign in in your browser where a service
  needs it; Firecrawl, Hugging Face, Context7 and Exa work without a key. An agent on a Claude or OpenAI subscription uses the connectors of that account (Gmail, Calendar, Drive, Notion and others) by itself, with no sign-in in the app; "Use another account" on a card signs in with a different one. For an agent with an API key, Google needs a client of your own, with the steps in the app. A tool that may
  send, change or delete something waits for your yes. Connected or ready to connect, every connector is a card, three
  in a row.
- **Skills** (under Plugins). Reusable instructions you switch on per agent. Write your own, add one of the 20 from the
  library, or import a folder with a `SKILL.md`. Each skill is a card.
- **Channels** (under Plugins). Chat with your agents from your phone. In Telegram every agent has a bot of its own. In
  Discord, Slack, Matrix, Mattermost and Signal the agents you choose share one bot, text only: start a message with a
  name ("Nova, what is on today?") to choose the agent, and the answer starts with that agent's name. Only the person
  who sends the one-time code is answered. In **WhatsApp** the agents share one linked number: you scan a QR code under
  Linked devices on your phone, and write in your own chat with yourself (or from another number you allow). WhatsApp
  has no official way to do this for a personal account, so the app links like WhatsApp Web through an unofficial
  library (Baileys, built into the app). WhatsApp may restrict or block a number that uses one, so a spare number is
  safer; the app says this before you link. The sign-in is a folder in the app's data on your computer, and Disconnect
  removes it. It works while the app is open and the computer is awake. Each chat app is a
  card; Details shows the agents connected and who can be reached there. Signal needs `signal-cli` installed on the
  computer. Services that deliver messages only to a public web address (LINE, Microsoft Teams, Google Chat, Messenger,
  WeCom, Feishu, Zalo, SMS) are not possible from a desk computer, and the page says so.
- **Scheduled Jobs** (under Routines). Give an agent a job to do on a timetable: every so many minutes, daily, weekly or
  cron. All jobs are on one page, as cards or as a list, where you make, edit, switch off or run one. They run while the
  app is open or in the tray.
- **Agentic Workflows** (under Workflows). Every scheduled job opens as a flowchart: its trigger, the numbered steps of
  its instructions, the decisions with the other ways it can go, and its report, with the marks of the last run. Its
  Execution tab lists that job's runs with the same steps, where a running one can be stopped.
- **Execution of all workflows** (Agentic Workflows ▸ Execution). The runs of every scheduled job in one table, newest
  first, with a search and filters.
- **Agent onboarding** (built in, the first row of Agentic Workflows, with its status and last executions). Each agent reads the company profile and goals, every page
  of the Company Ontology, what you told all agents and its own role, then answers CONFIRMED with what it will do.
  The page shows where each agent stands (Not onboarded, Onboarding…, Onboarded, or Pages changed when a page was
  changed after it confirmed) and its onboarding runs. The Agent page shows the same badge, and
  an agent's own page has the button **Start onboarding** (**Onboard again** once it has confirmed).
- **Ontology re-training** (built in, the second row of Agentic Workflows). Every month, on the day you choose, each active
  agent goes through the Company Ontology again, the pages that changed first, and answers with what it will do
  differently. One that missed it is flagged in red on the Agent page and at the top of its own page, with **Re-train now**.
- **Active, Stopped and Terminate** (the Agent page). A stopped agent keeps everything and takes no work. Terminate
  removes an agent with its memory, scheduled jobs and onboarding, after asking, and offers "Stop it instead". The
  editor of an agent or a person has the same button (Terminate or Remove) at its foot. A ready-made role is listed by
  its role (Finance, Marketing…), and you name the agent yourself.
- **Webhooks.** Outgoing: POST a run's result to a URL, signed with HMAC-SHA256 if you set a secret.
  Incoming: start an agent with a POST to `http://127.0.0.1:<port>/hooks/<id>` and a bearer secret.
- **CEO Appointments and CEO Calendar** (under CEO). CEO Appointments lists what you have to follow, on two tabs:
  **Today** and **Upcoming**, each with its count. CEO Calendar shows the same by month: your appointments, and
  your open tasks that have a date. Tick a task on either page and it leaves both. Reminders as before. Agents
  with the Planner tool can read the diary and add to it.
- **Prompt Library** (under CEO). Templates with blanks: `{{topic}}`, or `{{words|100}}` with a ready answer. The
  app fills in `{{today}}`, `{{weekday}}`, `{{company}}`, `{{ceo}}` and `{{agent}}`. **Use** a template, fill in the
  blanks, pick an agent or a team and **Send** it as a task, or **Copy** it. Fifteen starter templates, your own
  groups, search, and **Bring In From Scheduled Jobs…**. In a chat, the library button puts a filled template in the box.
- **Company Ontology ▸ Update from Sources…** You choose what an agent reads: email (through Gmail), the calendar, meeting
  minutes and transcripts in Google Drive, accounting records (QuickBooks or Xero), the team's own finished work, and up
  to 10 folders and files. Pick an agent and press **Authorise This Scan**. The agent only reads, with a fixed list of
  tools the app checks, and only proposes: you **Accept**, **Edit Then Accept** or **Reject** each proposal. **Scans**
  records every scan. **Repeat on a schedule** lets the job Ontology scan repeat it for at most 365 days, each time
  only what is new, until you **Withdraw**.
- **Team file.** Export and import `workforce.json`. The same file works in LahLah OPC on Windows, Mac, iPhone,
  iPad and Android.
- **Keeps running.** Closing the window keeps the app running so schedules, the board and webhooks
  keep working. Open or quit it from its icon in the tray (Windows) or the menu bar (Mac). You can turn this off in Settings.

## Your keys and your data

- **API keys, connector tokens and sign-ins, and webhook secrets** are encrypted with Electron `safeStorage`, which on
  Windows uses the Data Protection API tied to your Windows account and on a Mac uses the Keychain. They are stored encrypted in
  `secrets.json` in the data folder named above. They are never written to the team file, an export, the run
  history or a log.
- **The window never gets a key back.** After you save a key, the interface is told only that one is
  set. All model, connector and webhook calls are made by the app's main process.
- **What leaves your computer.** When an agent runs, its task, instructions and tool results go to the model
  provider you chose, using your key, or through Claude Code or Codex when the agent runs on a subscription. Calls to connectors and outgoing webhooks go to the addresses you
  entered. A chat with an agent goes through the chat app you connected it to; its last 24 messages are kept on your
  computer until you start a new conversation or disconnect. Nothing is sent to Tertiary Infotech, there is no telemetry and there is no auto-updater. The
  app asks for your consent before the first model call, and you can withdraw it in Settings.
- **Incoming webhooks** are off until you turn them on. The listener binds to `127.0.0.1` only, so
  other devices on your network cannot reach it, and every webhook needs its own secret.
- AI answers can be wrong. Check anything important. Each answer has "Report a problem with this answer".

[Privacy](https://www.tertiaryinfotech.com/privacy) · [Terms](https://www.tertiaryinfotech.com/terms) ·
[Tertiary Infotech Academy Pte Ltd](https://www.tertiaryinfotech.com)

## Other editions

- iPhone and iPad, and our company's own native Mac edition (TIA LahLah OPC, not offered for download): <https://github.com/alfredang/tialahlahopc>
- Android: <https://github.com/alfredang/lahlahopc_android>
- Windows and Mac (this repository): <https://github.com/alfredang/lahlahopc>

Every edition implements the same shared spec: [docs/WORKFORCE-SPEC.md](docs/WORKFORCE-SPEC.md).

## Building and testing

You need Node.js 22.18 or later.

```sh
npm ci
npm run typecheck   # TypeScript, no output when clean
npm test            # unit tests (vitest): engine, schedules, team file, MCP client, webhooks, planner
npm start           # build and open the app
npm run e2e         # build, then drive the real app with Playwright against local stub servers
npm run dist:win    # build release/LahLah-OPC-Setup.exe (run this on Windows)
npm run dist:mac    # build, sign and notarize release/LahLah-OPC.dmg (run this on the signing Mac)
```

The unit tests and the end-to-end script need no API key and call no model provider: a local stub server
plays the provider, a local MCP server checks the connector Test button, and `tests/fakeCli.mjs` stands in for
Claude Code and Codex.

The installer is built by GitHub Actions ([.github/workflows/release.yml](.github/workflows/release.yml))
on `windows-latest` when a tag such as `v4.2.0` is pushed, or when the workflow is run by hand. It is
attached to the GitHub Release for the tag as `LahLah-OPC-Setup.exe`.

The Mac app is built and signed by hand on the signing Mac with `scripts/build-mac.sh`, then attached as `LahLah-OPC.dmg` to
the same release of this repository (`gh release upload <tag> release/LahLah-OPC.dmg`), where the download link points. `src/platform.ts`
holds the few words that differ between the two systems.

### How the code is laid out

| Folder | What is in it |
|---|---|
| `shared/workforce/` | The engine as plain TypeScript with no Electron: team file, schedules, provider clients (Claude through `@anthropic-ai/sdk`, the others through `fetch`), MCP client, agent loop and tools, Kanban dispatcher, webhooks. |
| `shared/` | The planner model, the natural-language entry parser and the typed bridge between window and main process. |
| `electron/` | The main process: secure storage, files, the 127.0.0.1 webhook listener, the browser sign-in, connectors that are programs, the tray, and the bridge handlers. |
| `src/` | The window (React). It is sandboxed, has no Node access and no network access of its own. |
| `tests/` | Unit tests, the stub provider, MCP servers and sign-in service, and the end-to-end script. |
