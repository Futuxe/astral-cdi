# Device blocks

Open **Device blocks** in the top bar of Astral's Windows dashboard. The four-block icon is next to fullscreen. The map shows where a request goes, from Astral through the simulator or Home Assistant to one named device.

## Try it with no equipment

1. Select **Try a demo**. Astral attaches a simulated Studio door and Desk light.
2. Select **Studio door** on the map, then **Close**. Review the target and confirm. Use **Reset simulator** to return the simulated door to open.
3. Drag **Ceiling fan** onto the map, or select it with the keyboard. Give it a unique, easy-to-pronounce name and choose **Attach block**.
4. Close the panel with Esc. Ask the Windows assistant “Astral, turn on the ceiling fan.” After you hear the device name, answer “yes” or “no”. Try “Astral, check the ceiling fan.” Status checks require no confirmation.
5. Reopen the panel to see the last reading. **Edit** changes the voice name. **Detach** removes the connection without changing the physical device. **Reset simulator** affects only simulated states.

Names must begin with a letter and use 2–40 English letters, numbers or spaces. Leave out the leading “the”. Commands match the full name. If the intended device is “Studio door”, say “close the studio door”. A name can be as short as “Door” if that's your only door. Use different names for live and simulated devices. The simulator never connects to hardware.

## Connect a Raspberry Pi

Astral uses the [Home Assistant REST API](https://developers.home-assistant.io/docs/api/rest/). A Pi can run [Home Assistant](https://www.home-assistant.io/installation/raspberrypi/) or provide devices to an existing Home Assistant installation. There is no raw GPIO, relay, shell or arbitrary service block.

1. In Home Assistant, set up and test one light first. Create a dedicated non-admin account with the smallest practical access and a long-lived access token. Keep the token private.
2. Open **%USERPROFILE%\.astral\cloud-keys.env** on the PC (or the file inside your custom Astral profile). Add these lines with your own values. Keep your other settings. Never commit or paste this file into chat.

```dotenv
ASTRAL_HA_URL=https://home.example.net:8123
ASTRAL_HA_TOKEN=your-long-lived-access-token
```

3. Use a valid trusted HTTPS origin. Astral accepts HTTP only at 127.0.0.1 or [::1] for a local bridge. Redirects are disabled. Keep the service on a trusted network.
4. Completely exit and restart Astral. Open **Device blocks → Live devices**. Select the light, set a voice name and attach it. Confirm the label says **Live** before sending a command. **Refresh devices** reads the latest states. If you change servers, detach the old blocks and link them again.

The token stays on the PC. Device names, entity IDs, the bridge identifier and simulator values persist in `devices.json` in your Astral profile. The device editor accepts only local PC requests. If Owner Lock is enabled, use the authorized window. Paired clients with access to the assistant can check named devices and request a stop. Live actions that require confirmation need the PC. Voice history and the activity log can include device names and states. Exact matches use a local command handler before the chat model. Follow the normal Windows assistant path, since standalone phone models do not use the PC handler.

## Supported devices

| Home Assistant entity | Example | Behavior |
| --- | --- | --- |
| Light or fan | “Astral, switch off the desk light.” | Confirm to turn on or off. |
| Sensor or binary sensor | “Astral, check the room temperature.” | Read the current value and unit when available. |
| Door or garage cover | “Astral, close the studio door.” | Review the target and confirm. Close and stop must both be supported. |
| Same cover | “Astral, stop the studio door.” | Sends a stop request immediately. This cancels pending closure proposals for that door. |

A network request can fail or arrive late. “Sent” means the bridge accepted the service call. Check the physical result and refresh the reading. Astral never automatically retries movement. Board requests expire in 30 seconds. The Windows voice response window is 12 seconds after speech, subject to that overall deadline. Editing the board cancels pending approvals.

## Door safety

Use a door controller designed for remote closure with independent, working obstruction protection and a physical stop. Keep the doorway in view and clear of people and pets. Never rely on Astral, the Pi, a sensor reading or a network stop as a safety system. Use the physical control if there is any danger.

Attach only a compatible [cover](https://www.home-assistant.io/integrations/cover/) with the correct [safety binary sensor](https://www.home-assistant.io/integrations/binary_sensor/). The sensor must be off when safe, on when unsafe and report its state regularly. A valid Home Assistant `last_reported` time no more than 60 seconds old is required when pairing, proposing closure and confirming it. The controller must report open for closure. Missing, stale, future or unsafe reports block the request. Never override this requirement with a fabricated sensor. A controller without these protections can still expose a read-only contact sensor for status.

## Test the editor

Run `python -m pytest tests/test_device_blocks.py tests/server/test_astral_reply_events.py` in the desktop environment. The browser check needs Chrome, Node 24, playwright-core, FastAPI, httpx and uvicorn. In a disposable checkout, run these commands from the root with the package installed. Start the last command in a second terminal while the fixture is running.

```sh
node -e 'const fs=require("fs");fs.writeFileSync("test-panel.mjs",require("node:module").stripTypeScriptTypes(fs.readFileSync("frontend/src/components/DeviceBlocks.ts","utf8")));'
python -m uvicorn --app-dir tests device_preview:app --host 127.0.0.1 --port 9721
node scripts/check-devices.cjs
```
