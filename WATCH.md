# Apple Watch

Rep is a web app, so it can't read Apple Health. Shortcuts on the iPhone carry workouts to the sync server, and Rep fetches them from there. The steps, with buttons to copy each value, are in Rep under Settings, Apple Watch.

| Shortcut | What it does | Needs |
| --- | --- | --- |
| Rep Watch | Sends the last five workouts when one ends on the watch | iOS 26 and the free Actions app, for its Find Workout action |
| Rep Run | Starts Apple's Outdoor Run on the watch with today's planned minutes | Shortcuts on the watch |
| Rep Fitness | Writes a workout done without the watch into Apple Health | Nothing extra |

## What Rep Watch sends

`POST /watch` with JSON: `key`, the shortcut's own key, and `workouts`, one line of text per workout:

    type=Outdoor Run|start=2026-12-24T07:10:00-05:00|end=2026-12-24T07:34:00-05:00|time=23:41|miles=2.31 mi|kcal=248 kcal|hr=150|max=172

- `start` and `end` are required, in ISO 8601 with a time zone. Everything else can be blank or missing.
- Miles, kilometers and meters all work, and so do numbers with no unit when they make a sensible pace.
- Sending a workout again changes nothing, except that it can fill in what was blank.

`POST /watch/today` with the same `key` answers `{"minutes": 18, "name": "Easy run"}`.

## What happens in Rep

- A run becomes that day's planned run, or fills in a run you timed in Rep at the same time. What you typed stays.
- Lifting adds heart rate and calories to the workout you logged at that time.
- Everything else gets its own card in History, with its type, time, heart rate and calories. That covers lifting that isn't in Rep, and kinds like soccer or bowling. Lifting of ten minutes or more also counts toward Home's workouts, the week streak and goals about training days.
- **Add sets** on a lift's card turns it into a normal workout at the time the watch recorded, so its weights and muscles count from then on. Start from a routine or pick exercises. **Edit sets** corrects it later.
- Deleting a workout removes it from Rep on every device, and the next send doesn't bring it back. Apple Fitness keeps its copy.
- Soccer makes that day's run optional and the next day's short. For two days it also takes a set off your leg lifts and keeps their weight where it was (learn.js).
- A run that was meant to be easy but averaged 85% or more of your highest heart rate counts as a hard one, so the week after doesn't get longer. Your highest is taken from soccer, hard runs and runs with pick-ups; until one of those has come in, no run is judged. Average heart rate changes nothing about lifting, because it follows how fast you move between sets, not how heavy they are.

The key can only add workouts and read today's run. It is kept as a hash, and a new one ends the old one. Workouts stay on the server for 90 days, and the app fetches the last 30. Once fetched they are part of your Rep data, so they stay. Routes, pace per mile and heart rate over time are not sent.
