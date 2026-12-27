# SolarEdge-hybride testen met dongle en NRG Monitor

De simulator bootst de registers uit onze SolarEdge-presets na. Hij gebruikt
alleen de standaardbibliotheek van Python 3. Er zijn geen pakketten nodig.
Dit is een testbron voor onze connectors, geen volledige SunSpec-implementatie.
De echte SolarEdge wordt tijdens de test vervangen door het IP-adres van de
computer; de simulator maakt zelf geen verbinding met de dongle of omvormer.

## Starten

Voer vanuit de projectmap uit op een computer die de dongle via het lokale
netwerk kan bereiken:

```sh
python3 tools/solaredge_modbus_simulator.py --scenario discharging
```

De server luistert op TCP-poort **1502**, unit-ID **1**, op alle netwerkinterfaces.
Sta inkomende verbindingen voor Python toe als de firewall daarom vraagt.
Gebruik op de dongle het LAN-IP van deze computer, niet `127.0.0.1` of `0.0.0.0`.
Houd de computer wakker. Stop met Ctrl+C.

Automatisch alle scenario's doorlopen, elk 60 seconden:

```sh
python3 tools/solaredge_modbus_simulator.py --cycle-seconds 60
```

## Dongle instellen

Bewaar eerst de bestaande connectorinstellingen om ze na de test te herstellen.

1. Kies voor **PV · Modbus TCP** de preset **SolarEdge SunSpec** en pas die toe.
   Schakel de connector en **Hybride omvormer** in.
2. Kies voor **Accu · Modbus TCP** de preset **SolarEdge** en pas die toe.
   Schakel deze connector ook in.
3. Gebruik bij beide hetzelfde computer-IP, poort **1502**, unit-ID **1** en
   meetinterval **5 seconden**. Sla beide configuraties op.
4. Controleer dat **Data naar NRG Monitor** aanstaat en de monitor gekoppeld is.
   Laat de dongle ook normale P1-telegrammen ontvangen voor periodieke verzending.
5. Schakel connector-diagnose in. Beide connectors moeten goede uitlezingen
   tonen zonder fouten. De terminal toont PV-aanvragen op 40083/40084/40093/40095
   en accu-aanvragen op 57716/57732/57734.

De PV-waarden zijn int16 AC-vermogen met SF 0 en uint32 totaal-Wh met SF 0,
hoog woord eerst. Accuvermogen en SOC zijn float32, status is uint32,
alle drie met **word swap aan**. De statuscodes zijn 7=rust, 3=laden, 4=ontladen.

## Verwachte waarden

| Scenario | Omvormervermogen | Accuvermogen | SOC | Accustatus | Geschat PV-vermogen |
| --- | ---: | ---: | ---: | --- | ---: |
| `pv` | 2500 W | 0 W | 60% | Rust | 2500 W |
| `charging` | 1500 W | +1000 W | 65% | Laden | 2500 W |
| `discharging` | 1200 W | -1200 W | 55% | Ontladen | 0 W |
| `night` | 0 W | 0 W | 50% | Rust | 0 W |
| `grid-charging` | -1000 W | +1000 W | 45% | Laden | 0 W |

Het teken van de accu volgt de dongleconventie. Dit test onze gegevensketen;
het bewijst niet de tekenconventie of het rendement van echte SolarEdge-hardware.
AC-vermogen is een afzonderlijke testwaarde. Het script berekent daaruit geen
zuivere zonneproductie. De AC-totaalteller begint op 22.268.460 Wh en loopt op
bij positief AC-vermogen, ook tijdens ontladen.

Op het **webdashboard** verwachten we het getekende omvormervermogen en
de accuwaarden uit de tabel. De PV-dagopbrengst is in hybridestand onbeschikbaar.
Op de **NRG Monitor** verwachten we de accuwaarden en beide PV-schattingen in
de bestaande PV-meters. Start met alleen `discharging` en zonder eerdere
metingen voor deze dag. De dagteller moet op **0 Wh** blijven,
ook terwijl de gesimuleerde AC-totaalteller stijgt.

## Vaste waarden aanpassen zonder herstart

Maak een JSON-bestand, bijvoorbeeld `/tmp/solaredge-state.json`:

```json
{"ac_w": 1200, "battery_w": -1200, "soc": 55, "state": 4}
```

Start vervolgens:

```sh
python3 tools/solaredge_modbus_simulator.py --state-file /tmp/solaredge-state.json
```

Het bestand wordt bij iedere aanvraag opnieuw gelezen. Ontbrekende velden
komen uit het gekozen scenario. Ongeldige JSON of waarden geven Modbus-fout 4;
na herstel van het bestand werkt de volgende aanvraag weer.

## Fout lokaliseren

- Geen Modbus-aanvragen in de terminal: controleer computer-IP, firewall,
  netwerkbereikbaarheid en connectorinstellingen.
- Accu fout op het webdashboard: vergelijk ruwe registers en word swap met
  de diagnose. Controleer dat beide connectors actief zijn.
- Accu goed op het webdashboard, maar ontbreekt op de monitor: onderzoek de
  ESP-NOW-keten. Controleer in donglelogging of `ASK_ACCU` binnenkomt en of er
  verzendfouten zijn. De simulator kan geen ESP-NOW-verkeer waarnemen.
- Om verzenden en ontvangen definitief te onderscheiden zijn logs aan beide
  kanten nodig: het Modbus-log alleen bewijst geen ontvangst op de monitor.

Extra regressiecontrole voor een installatie zonder accu: kies `pv`, schakel
de accuconnector en de expliciete hybridestand uit, en laat de opgeslagen
accu-instellingen staan. Met de hybrideherkenningscorrectie moet de dagopbrengst
beschikbaar worden en na enige tijd oplopen vanaf de eerste tellerstand.

Herstel na afloop beide connectors naar de echte omvormerinstellingen.

## Automatische protocoltests

```sh
python3 tests/test_solaredge_simulator.py
python3 tests/test_hybrid_solar.py
```

De protocoltest gebruikt lokale TCP-verbindingen en simuleert PV- en
accuregisters. De firmwaretest speelt onder meer zes uur nachtelijke ontlading
af en controleert het PV-vermogen en de PV-dagteller voor de monitor. Gebruik
de fysieke dongle en monitor voor de ESP-NOW-overdracht en schermweergave.
