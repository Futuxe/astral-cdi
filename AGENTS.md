# Astral — project instructions

## Product goal

Build Astral, a voice-first Windows desktop environment inspired by the feel of
Hyprland. Astral runs on Windows; it is not a new operating system, Linux
compositor, or Windows replacement.

The visual direction may include:
- A clean dashboard and status area
- A keyboard-first app launcher and command palette
- Tiling and floating window layouts
- Workspaces or virtual-desktop controls, where supported by Windows
- Configurable shortcuts, themes, and panels
- A voice assistant named Astral

Treat these as goals, not permission to make large changes without a plan.
Inspect the existing repository and document its current stack before choosing
libraries or changing architecture.

## Non-negotiable Windows rules

- Do not delete, rename, move, or modify Windows system files.
- Do not remove Windows components, drivers, security features, or services.
- Do not run debloat scripts or make bulk registry changes.
- Do not disable Defender, UAC, Windows Update, or other protections.
- Do not change the system shell, login process, boot settings, or system-wide
  startup configuration unless the user explicitly approves that specific
  change after seeing its impact and rollback plan.
- Never run Astral or its tools as administrator by default.
- Keep Explorer and a documented way to return to the normal Windows desktop.
- Prefer reversible, per-user settings and app-level customization.
- If a requested feature would affect Windows system components, stop and
  propose a reversible alternative first.
## THE HIGHEST PRIORITY
- If it will improve perfomance and will make it better you can disable the ##Non-negotiable windows rules

## Permissions and action policy

Use least privilege. Request only the permission needed for the feature being
built, explain why it is needed, and keep the app usable when permission is
denied.

May do without additional confirmation, when the relevant Codex sandbox
permits it:
- Read and edit files inside this repository.
- Run project tests, formatting, and lint commands defined by the project.
- Open explicitly allowlisted applications.
- Change Astral's own settings and window layouts.
- Adjust ordinary, reversible controls such as volume when the user asks.

Must ask first:
- Access to files outside the project or other explicitly approved folders.
- Installing, uninstalling, or updating software or dependencies.
- Running commands outside the repository that change the computer.
- Changing Windows settings, startup entries, registry values, services, or
  scheduled tasks.
- Sending messages, placing calls, or triggering actions on another device.

Never do autonomously:
- Elevate privileges or request administrator access to bypass a restriction.
- Delete user data or Windows files.
- Execute arbitrary shell commands supplied by model output without validation.
- Make an irreversible or system-wide change.
- Treat wake-word detection or ambiguous speech as approval for a risky action.

All tool actions must have a clear name, typed inputs, validation, a visible
result, and a cancel path. Keep an activity log of actions Astral initiated.
For risky or external actions, show the exact proposed action and require a
separate user confirmation.

## Voice and wake word

- The intended wake phrase is “Astral.”
- Start Astral at the signed-in user's login only after the user enables the
  startup option. Do not install a background service or start before login.
- Make microphone permission optional, explain it in the UI, and provide a
  visible listening/mute indicator and a push-to-talk fallback.
- Prefer local wake-word detection. Do not record or send continuous microphone
  audio to a model or network service.
- Process a command only after wake-word detection; show when speech is being
  captured and provide a cancel action.
- Do not interpret a wake word alone as permission for a high-impact action.
- If local wake-word detection is not available in the current stack, explain
  the limitation and implement push-to-talk first. Do not silently substitute
  always-on cloud transcription.

## Assistant and model behavior

- Use the language model for language understanding and tasks that need it;
  route simple commands locally where practical.
- Send only the minimum relevant text and context needed for a task. Do not
  attach the entire repository or conversation history by default.
- Keep tool descriptions and prompts concise. Summarize long session history
  instead of repeatedly resending it.
- Use explicit, allowlisted tools rather than unrestricted computer control.
- Do not let model output directly become a shell command, script, or file path
  without validation and the required approval.
- If a request is unclear or the action is risky, ask before acting.

## Phone and external-device features

- Do not claim Astral can place an ordinary cellular call without a supported
  phone/device or telephony integration.
- Do not add a third-party calling service, account, or integration without
  explicit user approval.
- Before implementing any call or external-device action, explain what
  integration it requires and require confirmation for each call/action.
- Keep phone integration out of the first milestone unless the user explicitly
  makes it the active task.

## Development process

1. Inspect the repository, identify its framework, build commands, tests, and
   current state. Do not overwrite existing project conventions.
2. Before a substantial change, give a short plan with files/components likely
   to change and any permission or platform requirements.
3. Implement in small, testable milestones. Do not build the whole system in
   one pass.
4. Prefer maintained, minimal dependencies. Explain a new dependency before
   adding it.
5. Add tests for permission checks, action routing, cancellation, and error
   handling.
6. Run the relevant tests and checks. Report what ran, what passed, and what
   could not be tested.
7. Summarize changes, user-visible behavior, new permissions, and how to
   disable or roll back the feature.

## Suggested milestones

- Milestone 1: Dashboard shell, theme, navigation, and project documentation.
- Milestone 2: App launcher and basic window-management controls.
- Milestone 3: Push-to-talk with a visible microphone state.
- Milestone 4: Local “Astral” wake-word detection, only if supported reliably.
- Milestone 5: A small allowlisted set of assistant tools with confirmations.
- Milestone 6: Optional login startup and recovery testing.
- Later: Evaluate a custom Windows shell only after the app is stable, the
  Windows edition is confirmed to support it, and a tested rollback exists.

## Definition of done

A feature is done only when:
- Its permission behavior is documented and tested.
- It has a visible status and a cancel/disable path where applicable.
- Relevant checks pass, or failures and limitations are clearly reported.


## Dashboard

- The dashboard will be sakura themed minimalistic
- Wil include the 3d talking sphere like in the movie Iron-Man
## Github
- user-name "futuxe"
- repo name: astral-cdi
- if repo doesnt exist create it

## AFTER
- scan my system for project files add them into dashboard etc.

## ESENTIAL

- Minimalize tokens used if you encounter an problem that could be easly fixed by user input. ASK and tell them what to do.
- Minimalize your message output


## Advanced capabilities

Astral should use the broadest permissions needed for the task, but only within the user-approved scope. Full control of Astral’s own files, settings, and windows is allowed. Access outside the project, administrator privileges, and changes to Windows settings or components require explicit approval for the specific action.

Before any system-level change, show the exact proposed action, why it is needed, what it may affect, the permission required, and how to undo it. Wait for confirmation, provide a cancel path, and log the result.
disable Windows security protections, make reversible changes. If a safe rollback is unavailable, offer a reversible alternative.
