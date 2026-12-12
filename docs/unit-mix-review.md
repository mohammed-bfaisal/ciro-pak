# Unit mix review against public Rescue 1122 material

Task T-27, checked 12 Dec 2026.

Question. Do the unit counts per incident in the optimizer (`backend/orchestrator/services/optimizer.py` and `src/console/incidents.ts`) match public Rescue 1122 practice.

Finding. No public document found that states how many units Rescue 1122 sends to each incident type. The per incident counts therefore stay marked as ASSUMPTION starting priors. Two public facts do bear on the model.

First, the incident mix. A PPI report carried by the Express Tribune for Punjab since 2004 gives road traffic accidents 40.66 percent, medical and other emergencies 53.88 percent, fire 3.13 percent, building collapse 0.16 percent, drowning 0.17 percent, crime calls 1.78 percent and explosions 0.12 percent. Training shifts should therefore be mostly medical and road accident calls with fire and collapse as rare but high priority events. Rescue 1122 Punjab also says over 97 percent of emergency calls relate to the ambulance service (rescue.gov.pk, AmbulanceService page).

Second, station composition. Punjab Planning and Development documents for new district stations list four ambulances, two fire trucks and one rescue vehicle per district station (pnd.punjab.gov.pk, Emergency Service 2009 2010). A Lahore district plan lists 54 ambulances, 300 motorbike ambulances, 18 fire vehicles and 6 rescue vehicles (pdma.punjab.gov.pk, Lahore). A fleet should be ambulance heavy.

Changes made. None to the counts. The seeded fleet is one unit per station entry, so it is thinner on ambulances than real practice. Raising ambulances in the demo fleet is a team decision. A Sindh specific source for Karachi was not found, the figures above are Punjab.

Open item. Ask a serving Rescue 1122 or Edhi dispatcher for their per incident dispatch rules. That would replace the assumption.
