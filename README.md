# HRWMS prototype

A clickable prototype of a human resource and workforce management system. Staff check their shifts, clock in and request leave. Supervisors plan the schedule and review requests.

Try it here: https://papa-foxy.github.io/demos/hrwms/

The login page lists demo accounts for both roles. Pick one and it fills in the form for you.

## What staff can do

- See today's shift and the week's schedule
- Clock in and out with a selfie
- Request leave, checked against their remaining leave days
- Ask to swap a shift with a colleague

## What supervisors can do

- Create, change and publish shifts
- Check clock-in selfies and verify attendance
- Approve or reject leave and shift swaps
- See who is planned and who is working today

The system blocks actions that break the rules. For example, a person can't be given two overlapping shifts or a shift during approved leave.

## Run it

There is nothing to install. Start any local web server in this folder:

```bash
python -m http.server 3000
```

Then open http://localhost:3000. The browser asks for camera access when you clock in. Without a camera, you can use a sample photo.

## How it's built

Plain HTML, CSS and JavaScript, with no framework.

| File | What it does |
|---|---|
| `app.js` | Pages, forms and dialogs |
| `db.js` | Data and business rules |
| `styles.css` | Styling |

Data is saved in the browser with IndexedDB, so each browser has its own copy and nothing is sent to a server. All reads and writes go through `db.js`, which makes it easier to switch to an online database later.

This is a prototype with sample data. The login is for demonstration only, so don't enter real staff details.
