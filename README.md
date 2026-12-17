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
- Some sites block visitors who come through a server.
- Pages run inside this site, so it is less secure than a normal browser. Do not use it for banking, email or anything important.

## Sign-ups

Anyone who opens your site can make an account. To lock it to just yourself, add an environment variable in Render named `LOCK_SIGNUPS` with the value `true` — then only the first (your) account can be made.

## A backup launcher

`launch.html` is a file you can keep on your computer and open by double-clicking, as another way in if the normal link ever gives you trouble. Open the file in `launch.html` with a text editor and change the address near the top to your own `.onrender.com` address, then double-click it. It loads your launcher and opens Lookout in a blank tab.

## Run it on your own computer

Install Node.js 22. Run `npm install`, set `DATABASE_URL`, run `npm start`, then open http://localhost:3000.

## Licence

AGPL-3.0, because the browser engine ([Scramjet](https://github.com/MercuryWorkshop/scramjet) and libcurl-transport, by Mercury Workshop) uses it. If other people use your copy, they must be able to get its source code. A public GitHub repository covers that. Weather data by [Open-Meteo](https://open-meteo.com/) (CC BY 4.0).
