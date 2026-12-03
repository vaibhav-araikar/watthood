# Location architecture

> Planning reference extracted from the supplied master instructions. Requirements are not implemented unless stated in the progress tracker.

## 10. Important Location Feature

The charger location and charger owner's current location are completely independent.

The host registers the permanent address where the charging equipment is installed, such as:

- Home
- Workplace
- Apartment
- Other authorized property

Convert the address into coordinates using a suitable geocoding service.

Allow the host to confirm the map pin.

Use a coordinate source that explicitly permits permanent storage for our use case.

Store coordinates using MongoDB GeoJSON with longitude first and latitude second.

Use MongoDB 2dsphere indexing to discover nearby chargers based on the driver's current or manually selected location.

The host's live GPS location is NOT required.

Hosts must be able to receive charging requests even when:

- Their phone's GPS is off.
- They are away from their home.
- They are in another city.
- The app is in the background, where supported.
- Their phone screen is locked, where supported.

Use Socket.IO for connected applications.

Use appropriate background push notification integrations for web, Android and iOS.

Push notifications depend on internet connectivity, valid device registration, notification permissions and operating system restrictions.

Do not continuously track charger owners.

Show approximate charger locations before booking confirmation.

Reveal exact addresses and precise navigation coordinates only to authorized booking participants.

Prevent privacy leakage through precise public coordinates or unnecessarily precise distance responses.

Proposed search radius options:

- 2 km
- 5 km
- 10 km
- 20 km

Use straight-line distance for initial discovery and supported routing services for actual driving distance and directions.

Changing a registered charger's physical address must require renewed location verification.
