# Lookout

A private web browser that runs inside a website. Sign in with your password, type an address, and the page opens through the server.

## Put it online (free, on Render)

1. Unzip the download.
2. On github.com, create a new repository. Choose **Add file**, then **Upload files**. Drag in every file from the unzipped folder and commit.
3. On render.com, sign in with GitHub. Choose **New**, then **Web Service**, and pick the repository.
4. Use these settings:
   - Language: `Node`
   - Build command: `npm install`
   - Start command: `npm start`
   - Instance type: `Free`
5. Add an environment variable. Name: `PASSWORD`. Value: a password of at least 8 characters that you use nowhere else. Never put the password in a file on GitHub.
6. Deploy. Render gives you an address ending in `.onrender.com`.

## Good to know

- After 15 quiet minutes a free Render site goes to sleep. The next visit takes about a minute to wake it.
- Changing `PASSWORD` signs everyone out.
- Some sites block visitors who come through a server, and some video and sign-in pages will not work.
- Pages run inside this site, so a bad page has a better chance of reaching your other tabs here than in a normal browser. Do not use it for banking, email or anything important.
- Share the password only with people you trust. Their browsing comes from your server.

## Run it on your own computer

Install Node.js 22. In this folder run `npm install`, set `PASSWORD`, then run `npm start` and open http://localhost:3000.

## Licence

AGPL-3.0, because the browser engine ([Scramjet](https://github.com/MercuryWorkshop/scramjet) and libcurl-transport, by Mercury Workshop) uses it. If other people use your copy, they must be able to get its source code. A public GitHub repository covers that.
