# Job Scout

Step 1 of the job application agent: your preferences, the filter rules and the database tables.

## Run it
    npm install
    npm run dev      # open the local address it prints
    npm test         # checks the filter rules

## What is here
- `src/App.tsx`: preferences and feedback screens
- `src/rules.ts`: hard filters (14 day limit, deadline, role, location, pay, blocked words and companies)
- `src/CvUpload.tsx`, `src/readCv.ts`: PDF upload, read in the browser (the PDF file itself is not stored yet)
- `src/types.ts`, `src/defaults.ts`: data shapes and starting values
- `supabase/schema.sql`: tables with row level security

## Not built yet
- Supabase login and sync (settings are saved in the browser for now)
- Fetching jobs, AI scoring, CV tailoring and sending
- Level, job type, score, daily cap and sources are saved, but nothing uses them until the scout exists
- Feedback is saved, but nothing learns from it yet

`src/defaults.ts` holds personal details. Clear it before making the repo public.
