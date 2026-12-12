# Phone as a live demo camera (T-37)

Use any app that serves a single JPEG snapshot over the local network, for example an IP camera app on Android or iOS. Keep the phone and the laptop on the same Wi-Fi.

1. Start the app and note the snapshot address, for example http://192.168.1.5:8080/shot.jpg
2. Set these before starting the orchestrator.
   CIRO_PHONE_CAM_URL is the snapshot address.
   CIRO_PHONE_CAM_LAT and CIRO_PHONE_CAM_LON put the camera where the demo incident is.
   CIRO_PHONE_CAM_BEARING is the compass direction the phone faces in degrees.
3. Set CIRO_WATCH=1 to let Watch mode sample it, or press Check cameras on an incident inside its view cone.

Only http and https addresses are accepted. The phone is the team's own device, so its catalog licence reads Own device, team owned.
Point it at consenting people or a screen playing a licensed clip. Faces are blurred before the frame leaves the vision service, but the cascade is best effort.
Not tried on a real phone yet.
