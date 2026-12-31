# Google Play permission declarations

Paste these into the Play Console declaration forms.

## AccessibilityService

> Shelf is a focus and reading app. The accessibility service is the core
> enforcement mechanism of a reading session the user starts explicitly: while
> the session timer runs, Shelf detects which app comes to the foreground and
> sends blocked apps back to the home screen. The user configures the blocklist,
> or chooses strict mode where everything except self-selected apps is blocked.
> The service only reads the package name of the foreground window - it does not
> read screen content or window text, does not perform gestures on behalf of the
> user, and does not collect or transmit any data. That package name is used to
> never close Shelf itself, keyboards or system dialogs. Sessions always end
> automatically at the configured time, and the service stops enforcing when no
> session is active.

## QUERY_ALL_PACKAGES

> Shelf includes an app picker that lists installed apps so the user can choose
> which apps to block (or keep) during a focus session. Package names and labels
> are shown only on-device; nothing is transmitted. There is no other reason for
> querying all packages - no advertising, profiling or analytics use.

## Foreground service: media playback (FOREGROUND_SERVICE_MEDIA_PLAYBACK)

> Shelf reads the user's book aloud with an on-device voice. Playback starts
> only when the user presses Listen, and continues with the screen off like any
> audiobook. The media notification shows the book and lets the user pause. The
> service ends when the user stops listening or the book ends.

The form also asks for a short video: open a book, press Listen, lock the
phone, and pause from the lock screen.

## Notes for the reviewer

- The accessibility permission is optional: the reader, library, dictionary and
  stats all work without it.
- Strict mode can be switched off in Lock settings (with the commitment
  passcode, once one is set); the default keep-list includes the Phone and
  Messages apps. System Settings stays closed during a session because that is
  where the accessibility service could otherwise be switched off.
- No account is required to use the app.
