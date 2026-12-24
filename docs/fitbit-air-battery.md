# Fitbit Air battery

The header's band (`src/ui/shells/SyncStatus.tsx`) shows the Fitbit Air's battery, "37%", like WHOOP's battery slot.
Without a reading under 12 hours old it shows the sync's age ("12m") as before. A charging band shows a bolt; 20 % or
less (not charging) turns the number to the warning colour. The dot keeps showing the sync's state.

Tapping the band opens Settings › Data source, which lists the last reading with its age ("37%, read 20 minutes ago",
shown at any age) and **Last charged**. Pulse can't ask the band when it last charged, so it notes the time of the
last reading that saw it charging. A reading whose percent rose 3 points or more since a reading that did not see it
charging means a charge Pulse missed somewhere between the two: over an hour apart, Last charged shows that span
("Yesterday, 7:55 PM – Today, 5:01 AM"), not the time Pulse noticed. A rise after a charging reading is the same
charge running on, so it keeps the charging reading's time.

## Where the number comes from

The Air has no standard Bluetooth Battery Service. Its battery lives behind Fitbit's private Golden Gate channel, the
one Google Health syncs over. `modules/pulse-air` carries Golden Gate's open-source native stack and a port of
[fitbit-air](https://github.com/ThoreKoritzius/fitbit-air)'s battery read (MIT; attribution in
`modules/pulse-air/NOTICE.md`).

```mermaid
flowchart TD
  Sync[Pulse open: every minute<br>Data source opened<br>background task] --> Due{due? 5 min while open, 2 while charging,<br>1 on Data source, 60 from the background<br>Nearby devices granted? a Fitbit Air paired?}
  Due -->|no| Keep[keep the saved reading]
  Due -->|yes| Connect[connect to the bonded Air<br>subscribe to its tracker channel]
  Connect --> Quiet{Google Health syncing?}
  Quiet -->|busy, up to 10 s| Quiet
  Quiet -->|quiet| DTLS[Golden Gate: Gattlink, lwIP, DTLS 1.2<br>with the band's public BOOTSTRAP key]
  DTLS --> Get["CoAP GET /device/info<br>(refused: GET /md/606)<br>protobuf: 13 percent, 10 on charger, 12 millivolts"]
  Get --> Handoff[hand-off: a stack that refuses every key<br>makes the Air reset; Google Health takes over]
  Handoff --> Save[(AsyncStorage pulse.air.battery)]
  Save --> Header[header shows 37%]
```

## Costs and limits

- **Google Health glitch.** Any secure session, even a clean battery read, leaves Google Health's Alarms and band
  settings saying they can't sync for about a minute (found by AirBuzz, 0.9.11). Google Health's own data sync is
  not affected. So reads are paced: every 5 minutes while Pulse is open, every 2 while the band charges (it is off
  the wrist then), on opening Data source when the last read is over a minute old, and at most hourly from the
  background task. There is no cheaper source: bonded to Google Health the Air does not advertise, so there is no
  broadcast to listen to.
- **Permission.** It reads only when Nearby devices is already granted (Settings › Live heart rate asks for it). It
  never asks on its own.
- **Unofficial.** The channel is private and a firmware update could break it. One did: from 67.20001.254.14 (December
  2026) the band answers 4.01 Unauthorized to `/md/606`, the path Pulse 1.0.0 reads, and gives the same fields at
  `/device/info`. Pulse asks the new path first and the old one when the band refuses it, in one session. Failures
  leave the header on the sync age and send `air.battery.failed` with the code (`docs/telemetry.md`).
- **arm64 only.** Other phones fall back to the sync age.
- **Not health data.** The reading stays in AsyncStorage, never in SQLite or telemetry.

## Files

| File | What |
|---|---|
| `modules/pulse-air/android/.../AirBattery.kt` | connect, wait for a quiet channel, DTLS, GET `/device/info` (else `/md/606`), hand-off |
| `modules/pulse-air/android/.../com/fitbit/goldengate/bindings/` | Golden Gate's Kotlin bindings (Apache-2.0) |
| `modules/pulse-air/android/src/main/jniLibs/arm64-v8a/` | `libgg.so`, `libxp.so`, built from Golden Gate `b8a6f255` |
| `src/health/airBattery.ts` | the hourly limit, the saved reading, `useAirBattery()` |
