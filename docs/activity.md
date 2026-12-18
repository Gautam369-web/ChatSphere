# Chat activity rollout

Apply prisma/activity.sql once to a staging copy of the existing schema in a transaction before rolling out the new code. It creates Story, Poll, PollVote and ChatDrop. Check the four tables and their indexes before releasing. Clearing a conversation also requires the new tables. Back up the target first. The script assumes none of these tables exists yet.

## Local checks

Use a disposable PostgreSQL instance on 127.0.0.1 port 55472 with the tester role and postgres database. In an isolated shell set DATABASE_URL to postgresql://tester@127.0.0.1:55472/postgres and NEXTAUTH_URL to http://localhost:33077 with a fresh NEXTAUTH_SECRET. Disable external push and mail integrations. Keep that environment for all steps.

1. Run npx prisma db push and node scripts/qa-activity.cjs.
2. Start Next with npm run dev -- -H 127.0.0.1 -p 33077.
3. With Chrome installed and playwright-core available on NODE_PATH run node scripts/verify-activity.cjs. Use a fresh fixture database for repeatable results.
4. For Android use a debug wrapper pointing to http://localhost:3000 with adb reverse tcp:3000 tcp:33077 on a test emulator. Keep the release app on HTTPS.

## Limits

Calls shows existing call records. Status supports text for 24 hours. Group polls allow one current choice per voter. Open a direct conversation and choose Timed shares in its menu for temporary notes, one-time photos and foreground coordinates. These items stay out of ordinary chat notifications. Opening a photo consumes it even if connectivity drops before it displays. Screenshots are possible. Expired entries are filtered on reads and cleaned up on later writes. Expiration does not guarantee immediate physical erasure or removal from backups. The server can read these contents.
