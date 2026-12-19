# Lookout

A private web browser that runs inside a website, with your own account. It saves your settings, tabs, history, notes and signed-in sites.

## What you need (all free)

- A GitHub account, to hold these files.
- A Render account, to run the site.
- A Neon account, to save your Lookout account. Render's free plan forgets files when it sleeps, so the saves live in a database.

## Set it up

### 1. Make the database

1. Go to neon.com and sign up. You can use your GitHub account.
2. Create a project. Any name works.
3. Click **Connect** and copy the connection string. It starts with `postgresql://`.

Treat that text like a password. Never put it in a file on GitHub.

### 2. Put the files on GitHub

In your repository choose **Add file**, then **Upload files**. Drag in every file from the unzipped folder, then commit.

### 3. Run it on Render

1. Choose **New**, then **Web Service**, and pick the repository. Use Language `Node`, build command `npm install`, start command `npm start`, instance type `Free`.
2. Under **Environment**, add a variable. Name: `DATABASE_URL`. Value: the text you copied from Neon.
3. When the site is live, open it and sign up straight away. The first account owns the site, then sign-up closes.

If you ran the first version, you can delete the old `PASSWORD` variable. It is not used now.

## Good to know

- Your saves are locked with your password inside your browser before they are sent. If you forget the password, nobody can recover them.
- Most websites keep you signed in through cookies and local storage, and those are saved. A few keep sign-ins in other places, so they will ask again on a new device.
- After 15 quiet minutes a free Render site goes to sleep. The next visit takes about a minute.
- Some sites block visitors who come through a server. YouTube asks you to sign in before videos play, because it blocks server and VPN addresses. Sites behind Cloudflare checks can do the same.
- If a site keeps loading or disconnects, switch the connection engine in Settings, under Web pages.
- Pages run inside this site, so it is less secure than a normal browser. Do not use it for banking, email or anything important.

## Two versions: yours and your friends'

The same files run as either version. Which one it becomes depends on one setting in Render.

**Your private copy.** In Render, add an environment variable named `OWNER_USERNAME` with your username (for example `CC`). Only that account can sign up or sign in. Every other account is shut out, and you get no connection limits.

**The friends' copy.** Make a second web service from the same GitHub repository, with its own `DATABASE_URL`, and without `OWNER_USERNAME`. Anyone can sign up. Each person gets fair-use limits so one person can't hog it.

For real priority, put the friends' copy on a separate Render account, with its own Neon project. On a single Render account both copies share the free monthly hours and bandwidth, so heavy use by friends could get your copy suspended too.

Optional settings for the friends' copy:
- `MAX_ACCOUNTS`: most accounts allowed (default 50).
- `TUNNELS_PER_PERSON`: most open connections per person (default 6).
- `LOCK_SIGNUPS` set to `true`: only the first account can be made.

## The admin panel

Your private site has an admin panel at `/admin` (Settings → Account → Admin opens it as a Lookout tab, lookout://admin). Only your account can open it. It shows who's on, data used, database space and memory, and lets you kick, block or delete accounts, make invite codes, open or close sign-up, change limits, block sites, post an announcement, and turn on maintenance mode.

To let it control your friends' site too, set these in Render:
- On **both** sites: `ADMIN_KEY`, set to the same long secret (at least 16 letters and numbers).
- On **your private** site: `FRIENDS_SITE`, set to your friends' link, like `https://lookoutpublic.onrender.com`.

The panel never shows which websites people visit, and it can't read anyone's saves.

People on the friends' site can send you feedback from the Feedback button in the bottom-right corner of the start page (or Settings → Account → Send feedback). They pick what it's about (site not working, idea, problem, other), and it shows up in the panel under the Friends' site tab with that label. Anyone who doesn't want the button can turn it off in Settings → Start page → Feedback button.

## Chat

The friends' site has a chat built in, like a small Discord server. Everyone with an account is in it automatically. Open it with the chat button on the toolbar, the Chat button on the start page, or Alt+C. It opens as its own tab (lookout://chat).

- Channels: announcements and rules (only admins can post), general, off-topic, gaming, site-help and suggestions. You and your admins can add, edit, reorder and delete channels, set a topic, turn on slow mode, or make a channel read-only.
- Group chats: anyone can start one and add up to 10 people. Picking one person makes a private chat.
- Replies, emoji reactions, editing (press the up arrow), deleting, @mentions, typing and who's online.
- Roles: Owner (you), Admin, Mod and Member, each with its own color. Click someone's name to change their role, time them out, or ban them from the chat.
- Reports: anyone can report a message. You and your mods see them under Reports in the chat and can delete the message, time the person out, or dismiss it.
- Blocking: anyone can block someone. Their messages get hidden, and they can't add you to group chats.

You join from your private site as the owner. Your private site passes you through to the friends' site, so FRIENDS_SITE and ADMIN_KEY need to be set (the same ones the admin panel uses). Messages are saved in the friends' site database (the newest 5,000 per channel or group chat).

### Admin panel tools

- **Jump links** at the top go to each section.
- **Data used**: a chart of the last 30 days, the top users this month, and how close you are to Render's free 5 GB.
- **Accounts**: search and sort. Under **More**: Activity, Monthly data cap, Reset password (gives you a temporary password to pass on; their saved settings and sites get cleared), Block and Delete.
- **Activity log** (friends' and priority sites): saves the *names* of websites each account visits, like youtube.com, for 7 days. It never saves pages, searches or anything typed. Everyone is told: it says so when they sign up, in their Settings under Privacy, and on the download page. You can turn it off.
- **Invite links**: a link that opens sign-up with the code filled in. Tick "Gives priority access" and whoever signs up with it gets priority, even while sign-up is closed.
- **Chat**: pause the whole chat, handle reports, give roles, end time-outs and bans, and a word filter that catches tricks like `b4d w0rd`. Mods can also pin messages from inside the chat.
- **Tools**: speed test for all three sites (on My site), a schedule for announcements and maintenance, Disconnect everyone, Sign everyone out, Restart site, and Download backup.
- **Limits**: connections per person and a monthly data cap per person.
- **Starting look for new people**: the theme and start page new accounts begin with.

## Three levels: owner, priority and public

- **Owner** (your private site): only you, no limits, a server all to yourself.
- **Priority**: a third copy, only for people you pick. No limits, shared by just those people. It uses the public site's accounts, so they sign in with the same username and password and keep their settings.
- **Public** (your friends' site): everyone else, with the fair-use limits.

**Set up the priority site (once):**

1. Make a new free Render account with a different email. Each Render account gets its own free hours and bandwidth, so the priority site never shares them with the public one.
2. In the new account choose **New**, then **Web Service**, and pick the same GitHub repository. Use Language `Node`, build command `npm install`, start command `npm start`, instance type `Free`, and the same region as your friends' site.
3. Under **Environment**, add:
   - `DATABASE_URL`: exactly the same as your friends' site
   - `ADMIN_KEY`: exactly the same as your other two sites
   - `SITE_MODE`: `priority`
   - `FRIENDS_SITE`: your friends' site link, like `https://lookoutpublic.onrender.com`
4. Create it and copy its link (like `https://lookoutpriority.onrender.com`).
5. That's it: your friends' site and private site find the priority link by themselves within a minute. (If they ever don't, add `PRIORITY_SITE` with the priority link on both of them in Render.)

**Give someone priority:** in the chat, click their name and choose **Give priority access**. You can also use **Give priority** in the admin panel's Friends' site tab. Within a few seconds their Lookout shows a pop-up with **Switch now** and **Download its launcher**. After that, a Priority access button stays on their start page and in Settings → Account. Removing priority signs them out of the priority site within about 20 seconds. Blocking someone also takes it away.

## The download page

Each site's main address is its download page, and `/get` shows the same page. Lookout itself only opens from the launcher or a blank tab: visiting the address normally always shows the calculator.

**Share button:** the start page has a Share button with a step-by-step guide for getting a friend set up: the download address with a Copy link button, then Ctrl+E, the Degrees switch, 0000, downloading the launcher and making an account. Copy all the steps puts the whole guide in a message. The address is your priority site's, because its name looks like a plain calculator site. If you don't have a priority site, it's the friends' site. Turn it off in Settings → Start page.

**Every download is the normal launcher.** The download page on all three sites gives `Lookout.html`, which opens the friends' site. Your own launcher (`Lookout Owner.html`) is only in Settings → Account on your private site. The priority launcher only shows up inside Lookout for people you've given priority.

**YouTube app (`/youtube`):** Lookout has its own YouTube app, in a TV-style layout. The start page's YouTube button opens it, and so do Alt+Y and typing `lookout://youtube`. It has popular videos, search, a Watched list, and arrow-key moving like a TV. Videos play in YouTube's official embedded player, which loads straight from YouTube on the viewer's own connection. You can also paste any YouTube link into Search to play it. Typing youtube.com in the address bar still opens it through the proxy like any other site.

Search and the popular list need a free YouTube API key. Without one, the app still plays pasted links.

1. Go to console.cloud.google.com and sign in with a Google account.
2. Make a new project (any name).
3. Open **APIs & Services → Library**, search for **YouTube Data API v3**, and press **Enable**.
4. Open **APIs & Services → Credentials → Create credentials → API key**, and copy the key.
5. Optional but safer: on that key, choose **Restrict key → YouTube Data API v3**.
6. In Render, add `YOUTUBE_API_KEY` with that key on each site.

A free key allows about 100 searches a day across everyone. Lookout keeps answers for an hour, so repeated searches are free, and each person gets 40 searches an hour.

**Which Lookout am I on?** Your private site shows a gold **Owner** badge in the address bar and on the start page, the priority site shows a purple **Priority** badge, and the friends' site just says Lookout.

**Your own way in:** in Render, add an environment variable named `APP_PATH` with a secret path of your choice, like `/something-only-you-know`. Then `your-address/that-path` opens Lookout directly. It's kept in Render, not in the code, so nobody reading this repo can find it. Without `APP_PATH` there's no direct way in. It has a big Download the launcher button and three steps. The file it gives them already has the right address inside, so it opens your Lookout in a blank tab. Every site has its own `/get` page and launcher (Settings → Account → Download launcher).

The page is hidden behind a calculator. Anyone who opens `/get` sees a working calculator with "Calculator" on the tab. To get to the downloads:

1. Press **Ctrl+E**. The scientific calculator opens.
2. Turn on the **Degrees** switch.
3. Type **0000**, on the keyboard or the buttons.

Reloading the page hides it again. The "Get the launcher" link on the sign-in page goes straight to the downloads. The code only hides the page; it isn't a password, and the launcher file itself is still at `/download/launcher`. On a phone there's no Ctrl+E, so use the sign-in page link there.

## Privacy in the chat

- **You're hidden from the member list.** Nobody else sees you there or sees when you're online, and nobody can DM you or add you to a group chat. Your messages in channels still show your name. You can still DM anyone yourself.
- **Priority access is secret.** Only you can see who has it, in their chat profile and in the admin panel. Nobody else's chat or Lookout is ever told.

## Anonymous mode (chat)

Press the mask button next to your name at the bottom-left of the chat. In channels your messages show your highest role (Member, Mod, Admin or Owner) instead of your name, you look offline, and typing shows as "Someone". Group chats and DMs still show your name. Only you, as the owner, can see who's really behind anonymous messages. Mods can still delete them, and can time out the sender from Reports without finding out who it is.

## Handy extras

- The buttons under the start-page search box search Google, DuckDuckGo, YouTube or Wikipedia directly.
- Press Alt+/ to see every keyboard shortcut.
- Right-click the + (new tab) button to bring back a tab you closed.

## A backup launcher

`launch.html` and `launch-public.html` are files you can keep on your computer and double-click, as another way in if the normal link ever gives you trouble. They check that Lookout is answering first and wait while it wakes up. If the address is wrong or the site is down, they say so and let you type the right address, which they remember. The easiest way to get one with the right address already in it is **Settings → Download launcher** inside Lookout.

## Run it on your own computer

Install Node.js 22. Run `npm install`, set `DATABASE_URL`, run `npm start`, then open http://localhost:3000.

## Licence

AGPL-3.0, because the browser engine ([Scramjet](https://github.com/MercuryWorkshop/scramjet) and libcurl-transport, by Mercury Workshop) uses it. If other people use your copy, they must be able to get its source code. A public GitHub repository covers that. Weather data by [Open-Meteo](https://open-meteo.com/) (CC BY 4.0).


## Hosting on Northflank

Lookout has a `Dockerfile`, so Northflank (or any host that runs Docker) can build it.

1. In Northflank, make a project in a US region, then **Create new → Service → Combined service**.
2. Pick your GitHub repo and the `main` branch. Build type: **Dockerfile** (`/Dockerfile`).
3. Resources: the smallest free size is enough for a few people; Lookout uses about 130–180 MB.
4. Networking: port **8080**, HTTP, public. It's picked up from the Dockerfile.
5. Environment: the same settings as on Render (`DATABASE_URL`, `ADMIN_KEY`, and so on). Keep the same `DATABASE_URL` and everyone keeps their account.

**Moving a site without breaking old links:** on the old Render site, add `MOVED_TO` with the new address. Every visit, old launchers included, gets sent to the new site.

## Keep awake

Render puts a free site to sleep after 15 minutes without visitors, and the next visitor waits about a minute. Lookout stops that: every 10 minutes each site visits its own address and the other Lookout sites it already knows, so none of them ever sit idle for 15 minutes.

- The private site visits itself, the friends' site and the priority site. The other two never learn the private site's address.
- The friends' and priority sites visit themselves and each other.
- Each site has a **Keep awake** switch in the admin panel, with when each address last answered.
- Running all month uses about 744 of a Render account's 750 free hours, so keep one site per Render account.
- On other hosts, set `PUBLIC_URL` to the site's own address so it can visit itself. `KEEP_AWAKE` can list more addresses, separated by commas.

## AI

Lookout has its own AI assistant. Open it with the big **Ask AI** button under the search box (type a question first and it asks it straight away), **Alt+A**, or by typing `lookout://ai`. The ✦ button in the top bar (or **Alt+Q**) asks the AI about the page you're on: it copies that page's text (or just the part you've selected) into a new AI chat, and nothing is sent until you ask your question.

It runs on free AI services, with no card. Add one or more of these keys to each site's **Environment** settings on Render, then deploy. Lookout tries them in this order, and when one runs out of free use it moves on to the next by itself:

| Setting | Where to get it | Cost |
|---|---|---|
| `ANTHROPIC_API_KEY` | console.anthropic.com → sign up, verify your phone number, then **API keys** | A small one-time free credit for Claude. When it's used up, Lookout skips Claude. |
| `GROQ_API_KEY` | console.groq.com → sign up → **API Keys** → **Create API key** | Free, no card. Fast. Daily limits. |
| `GEMINI_API_KEY` | aistudio.google.com → **Get API key** → **Create API key** | Free, no card. Daily limits. |

One key is enough. Groq is the best single choice. The same key can go on all three sites, but they then share its daily limit.

- **Limits:** each person gets 60 AI messages a day (change it in the admin panel under **AI**, or with `AI_DAILY`). 0 turns the AI off. The owner isn't limited on their own site.
- **Privacy:** chats are kept only in the person's own browser. The server doesn't save them; it passes each message to the AI service and streams the answer back. The AI services have their own terms (some require you to be 18 or older, and free tiers may use what's sent to improve their models).
- **Models:** change them with `CLAUDE_MODEL` (default `claude-haiku-5-5`), `GROQ_MODEL` (default `openai/gpt-oss-120b`) and `GEMINI_MODEL` (default `gemini-flash-latest`).
- **Settings:** people can hide the AI button and the Ask AI button in Settings. Without any key, no AI buttons show.

### Claude on your own Lookout

Put `ANTHROPIC_API_KEY` only on your own (private) site, so your friends' messages don't use up your Claude credit. Claude answers first there, and when its free credit runs out Lookout switches to Groq by itself. You're never charged. For a smarter Claude, also set `CLAUDE_MODEL` to `claude-sonnet-5-5` (it uses the credit faster). The admin panel's AI section on your site shows these steps too.

## Start page and tabs

The start page begins clean: the Lookout logo, the search box, the Ask AI button and your own sites (it starts with none; press **Add site** or the star in the toolbar). The clock, greeting, quick search buttons, weather and notes are all off at first; turn any of them on in **Settings → Start page**.

The tabs button at the left of the toolbar (or **Alt+X**) hides the tabs, along the top or down the left, for more room. While they're hidden the button shows how many tabs are open; press it again to bring them back. **Settings → Tabs and toolbar → Hide the tabs** does the same.

## 5.5

### YouTube app, like YouTube
`lookout://youtube` (Alt+Y) now works like YouTube itself: a home feed with topic chips and a Shorts shelf, search that finds videos, channels and playlists, and a watch page with the description (clickable links and timestamps), comments, Like, Watch later, Share, Up next and autoplay. It also remembers where you stopped in a video. Channel pages (also `@handle` links), playlists, Shorts, a Subscriptions feed, History, Watch later and Liked videos are all here. Subscriptions, history and lists are saved in each person's browser only. History has **Clear all watch history**, **Pause watch history**, remove-one buttons, and the same for search history.

Everything comes from YouTube's official API, and videos play in YouTube's official player. A free API key allows about **100 searches a day for the whole site**, so searches are cached for 6 hours. Channels, comments, playlists and the Subscriptions feed don't use searches. Change the site's daily search budget with `YOUTUBE_SEARCHES_PER_DAY` (default 95).

### AI
- Edit a question and ask again, rename chats, search chats.
- Math is drawn properly (KaTeX), and code is coloured.
- **Pictures:** add, paste or drop a photo or screenshot and ask about it. With Groq, Lookout switches to its picture-reading model (`GROQ_VISION_MODEL`, default `qwen/qwen3.8-27b`).
- **Look it up:** looks facts up on Wikipedia (free and official) before answering, and lists the sources.
- Talk instead of typing (where the browser allows the microphone), and **Read aloud**.
- Long chats are trimmed to fit the free plans' per-minute limits.

### Temp mail
`lookout://mail` (the **Temp mail** button, or Alt+M) gives a throwaway email address for signing up to things without your own. New mail shows up by itself, codes are easy to copy, emails show with scripts off, and their links open in a Lookout tab. It uses mail.tm's free API straight from each person's browser (mail.tm's rules ask that it isn't passed through another server, and that they're credited). Addresses are kept in that browser only. They're temporary: losing one means losing the accounts made with it. Some networks block temporary email; then it offers to open mail.tm in a tab.

### Staying connected
If something removes Lookout's background worker, stops it, or cuts the connection (Wi-Fi drops, the computer sleeps, another program closes tabs), Lookout notices and reconnects by itself, then reloads your tabs. If the server can't be reached it says so and keeps trying. **Settings → Browsing → Reconnect Lookout** or **Alt+Shift+R** does it by hand.

### Other
- The calculator in front of the download page is now **Quick Calculator**: standard, scientific, percentages, a unit converter and a history panel. The secret way in is the same.
- When a site shows a "checking you're a person" page, Lookout explains it once. These checks are the site's own and appear more on shared connections.
- The tab count badge on the tabs button is gone.

