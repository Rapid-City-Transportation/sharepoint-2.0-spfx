# Rapid City Transportation - SharePoint Intranet

Canonical working notes for Claude sessions on this project. Read this before starting; it captures the things you cannot derive from the code in a few seconds.

## Project overview

SPFx solution for the Rapid City Transportation (RCT) intranet on Microsoft 365 / SharePoint Online: a public homepage plus a set of department hubs, a customer directory, and shared tools used by RCT staff (dispatchers, customer experience agents, team leads, trainers, managers). The app is used in Ontario, so AODA / WCAG 2.1 Level AA compliance is a legal expectation, not a nice-to-have.

## Stack

- **SPFx** 1.18.2 (Microsoft 365 / SharePoint Online)
- **React** 17.0.1
- **Fluent UI** 8.106.4. Do NOT suggest Fluent UI 9 / `@fluentui/react-components`; the entire codebase is on v8 and mixing v8 + v9 is a known compatibility headache.
- **TypeScript** 4.7.4 (rush-stack-compiler-4.7)
- **PnPjs** 3.26.0 (`@pnp/sp`) for SharePoint data access
- **DOMPurify** 3.x for sanitizing user-authored HTML before render
- **Node** 16.13+ or 18.17+ (see `engines`; Node 17/19/20+ will fail install and are not supported by this SPFx version)
- Build orchestrated by **Gulp** 4

## Commands

```
npm run serve        # local workbench / hosted workbench dev loop
npm run build        # debug bundle (sass -> lint -> tsc -> webpack)
npm run build:ship   # production bundle ONLY (no package; do not deploy from this)
npm run ship         # bundle --ship + package-solution --ship: builds the deployable .sppkg
npm run clean        # gulp clean
npm test             # gulp test
```

Deploy = `npm run ship`, then upload `sharepoint/solution/*.sppkg` to the App Catalog; `build:ship` alone does NOT refresh the .sppkg (a stale package deploys silently). Builds use `--max-old-space-size=8192` because the bundle is large enough to OOM Node otherwise. Keep that flag on any new build script. There is no device emulator here; `serve` against the hosted workbench needs a tenant URL in `config/serve.json` (each dev sets their own).

## Architecture and data flow

Each web part is a self-contained SPFx client-side web part: `XxxWebPart.ts` (entry: `onInit()` initializes data, `render()` mounts React) to `components/Xxx.tsx` (React root) to child components in sibling folders.

- **Data access is PnPjs only** (`@pnp/sp`), never raw REST or `SPHttpClient`. Each web part owns a per-site SPFI singleton in `services/spConfig.ts`, created once in `onInit()` via `initializeSP(this.context)`. Auth is delegated: `spfi(SITE_URL).using(SPFx(context))` runs as the signed-in user, so reads/writes obey that user's list permissions.
- **Graph** is used in exactly one place (Department page group gating), via `context.msGraphClientFactory.getClient('3')`.
- **External**: weather from Open-Meteo (`api.open-meteo.com/v1/forecast`, no API key), cached in `sessionStorage` for 30 minutes (saved location preference in `localStorage`).
- There is **no Power Automate, no Azure Function, and no app-only auth** in the repo. Any HTML from SharePoint rich-text fields is run through DOMPurify before `dangerouslySetInnerHTML`.

```
WebPart.onInit()
  -> services/spConfig.initializeSP(context)      per-site SPFI singleton (delegated, runs as user)
components/Xxx.tsx (React root, theme vars injected at root)
  -> hooks/ (useEmployees, useSearchCustomers, useNotifications, useWeather, ...)
       -> services/*Service.ts  ->  sp.web.lists.getByTitle(LIST).items   (SharePoint lists)
       -> FeedbackService       ->  SiteFeedback list
       -> weatherService        ->  api.open-meteo.com  (cached in localStorage)
  -> Graph (Department page only): POST /me/checkMemberGroups  (AAD group gating)
Shared chrome on every page: Navigation + Footer + ThemeTokens (all from rapidCityHomepage)
```

## Repository structure

```
src/webparts/
  rapidCityHomepage/      # home page + ALL shared chrome: Navigation, Footer, Hero,
                          #   BannerCarousel, DailyHighlight, WeatherWidget,
                          #   FeedbackModal, theme/
  customerContactCards/   # customer directory cards, detail view, drawers, notifications
  customerExperienceHub/  # CX team hub (private)
  sprqHub/                # SPRQ hub for CX (private); linked from the CX Hub
  teamLeadHub/            # team lead landing (private)
  trainersHub/            # trainers landing (private) + QuizzesPanel
  trainingHub/            # public training resources landing
  departmentPublicPage/   # multi-tenant public department page (one bundle, many depts)
  employeeDirectory/      # employee directory + detail view
src/webparts/rapidCityHomepage/theme/
  themeVariables.module.scss  # SCSS tokens (source of truth for component styles)
  _rct-components.scss        # shared component mixins / partials (focus mixin lives here)
  ThemeTokens.ts              # TS tokens injected as CSS custom props at the React root
scripts/                  # ad-hoc Python (Graph/list inspection). NOT part of the SPFx build and
                          #   GITIGNORED as a whole (holds the Graph app .env), so it exists only on
                          #   the user's machine. dispatch-hub-seed/ seeds the two Dispatch Hub lists.
config/config.json        # SPFx bundle manifest. Register every new web part here.
config/serve.json         # personal tenant workbench URL. Do NOT commit personal URLs.
```

Within a web part: `services/` (PnP + business logic), `hooks/` (React data hooks), `components/` (UI), `models/` or `components/types.ts` (interfaces).

## Pages / hubs inventory

| Page / hub | Code root | Page URL (SitePages) | Cross-page dependencies |
|---|---|---|---|
| Home | `rapidCityHomepage/` | `/sites/HomeTest` | owns shared Navigation/Footer/theme |
| Contact Cards | `customerContactCards/` | `/SitePages/ContactCards.aspx` | Navigation search + NotificationBell live here |
| CX Hub (private) | `customerExperienceHub/` | dept hub | reads `employeeDirectory` (`useEmployees`); links to SPRQ + Team Lead hubs. **Daily Task** tool (`components/DailyTaskBoard`, also mounted on the SPRQ hub with `scope=sprq`) shows today's rows of the `CX Daily Task List`; leads (`canGenerateTasks`: Employee Highlight Level Team Lead / Supervisor / Manager, or the Management or IT department tag, IT added 2026-12-08 so the people supporting the tool can test it) get the **Weekly scheduler**: preview, then Generate writes a week from the roster lists (`services/weeklyTaskGenerator.ts`), refusing when the week already has rows for that section (the message names the group and the dates, since a row edited INTO the week by changing its Date blocks it just like a generated one, which is what stumped a team lead on 2026-12-08), and since 2026-12-08 a red outlined **Delete week's tasks** button (own confirm step showing the live count) moves that section's rows for the week to the site Recycle Bin (`recycleDailyTaskRows`, restorable for 93 days) so leads clear and regenerate without opening the list |
| SPRQ Hub (private) | `sprqHub/` | `/sites/CustomerService576/SitePages/SPRQ-Hub.aspx` | reached from the CX Hub "SPRQ Hub" tile; the Client Accounts / Master Lists / Booking Forms tools read the `SPRQ Tools` list on the same site through the CX hub SPFI (no hardcoded fallback: an empty list shows an empty tool with a link to the list) |
| Team Lead Hub (private) | `teamLeadHub/` | `/SitePages/TeamLeadHub.aspx` | reached from CX Hub |
| Trainers Hub (private) | `trainersHub/` | `/SitePages/TrainersHub.aspx` | has `QuizzesPanel` |
| Training Hub (public) | `trainingHub/` | `/SitePages/TrainingHub.aspx` | linked from nav Employee Support |
| Department Public Page | `departmentPublicPage/` | `/SitePages/DeptHub-*.aspx` | `departmentKey` selects config; Graph group gating |
| Employee Directory | `employeeDirectory/` | `/sites/Management/SitePages/EmployeeDirectory.aspx` | Employee Highlight list (root site) |
| IT Support (public) | `itSupport/` | `/SitePages/ITSupport.aspx` | self-help toolbox (docs on RCT-ITTeam) + ticket form |
| Health & Safety (public) | `healthSafety/` | page TBD (`HealthSafety.aspx`) | emergency steps + always-visible poster panels (PDFs pending upload to compass "Health and Safety" folder) + Tools (3 policies pending, JHSC Documents pending, 4 external Ontario/WSIB links) + JHSC roster from Employee Highlight `JHSCRole` rows (live) + guided incident report form (hero CTA + "Did an incident occur?" card; writes to the compass `Incident Reports` list (item-level lockdown); one tenant Power Automate flow emails HR on each new report, and there is NO Health & Safety mailbox (decided with HR); types include `Other`; harassment reports flagged Confidential, HR-only; submit failure falls back to contacting HR directly) |
| Incident Review (HR, unlisted) | `incidentReview/` | page TBD (`IncidentReview.aspx` on compass; deliberately NOT in the nav, reached from the HR notification email or a bookmark) | HR's queue over the `Incident Reports` list: a "How this works" 3-step strip, New/Filed/All filters, per report **Mark as filed / Reopen** (writes `HRReviewed` only, plus `ReleasedToHS=false` defensively) and **Export PDF** (`utils/exportReportPdf.ts`: opens a clean printable report in a new tab and the print dialog; values inserted via textContent; no PDF library); reviewer = Override List Behaviors on the list (PnP `PermissionKind.CancelCheckout`, Full Control/Design only, NOT Manage Lists) plus EditListItems, everyone else gets a read-only view of their own reports (query also scoped by `AuthorId`); harassment treated as confidential by TYPE as well as flag; shows the authenticated Author and last Editor; imports the compass SPFI from `healthSafety/services/spConfig` |
| HR Support (public) | `hrSupport/` | `/sites/compass/SitePages/HRSupport.aspx` (LIVE in nav) | itSupport structural clone, final shape: email-HR hero (no request form; `hrRequestService.ts` deleted), dark Tools toolbox (Employee Handbook + WorkSMART PDFs by UniqueId from the compass HR Support folder, ADP Internal Job Postings + Statutory Holidays external links, plus a **Government Programs** tool (named so on purpose: RCT has no benefits plan and the posters are federal/provincial programs, so "Benefits & Perks" would mislead) listing every PDF in the compass `Documents/HR Support/Government Programs` folder through the compass SPFI from `healthSafety/services/spConfig`: file name = label, first poster auto-selected, poster switcher pills, a PNG/JPG with the same base name is what gets DISPLAYED (the embedded PDF viewer always shows a scrollbar, which the user rejects for posters) while the PDF stays the Open full / screen-reader copy, an image without its PDF is ignored, `HRSupport.aspx#programs` deep-links to it, no hardcoded posters), Other HR contacts list (no phone numbers by HR request) |
| IT Team Hub (private) | `itHub/` | page TBD (host on RCT-ITTeam) | mirrors the CX hub layout (banner, Tool Viewer, dark toolbox, team card); Documents library on `/sites/RCT-ITTeam` (delegated); Graph group gate; content only renders after access is proven |
| Dispatch Hub (private) | `dispatchHub/` | `/sites/Dispatch/SitePages/Home.aspx`: the Dispatch team site's HOME page, like the CX hub on its site (decided with Jackie 2026-11-19 after one day aimed at compass `DispatchHub.aspx`; the user edits Home.aspx and drops the Dispatch Hub web part in). The site's permissions gate it, so the web part has NO access gate of its own (the compass-era `useSiteAccess` gate was removed the same day); `DepartmentConfig.dispatch.resourcePageUrl` points at Home.aspx and its `accessSiteUrl` = `/sites/Dispatch` keeps the public page's "View Dispatch Department Hub" button hidden from people the site would refuse. The M365 group behind `/sites/Dispatch` is `a7921818-708f-455d-8b0b-6e14d09475d6`, which Graph labels "Dispatch Owners"; it is NOT wired as a Graph gate because `checkMemberGroups` needs an API-access approval nobody has verified. Public page: `compass/SitePages/Dispatch.aspx` hosting `departmentPublicPage` with `departmentKey` = dispatch, LIVE in the nav's Department Hubs dropdown since 2026-11-18 | structural copy of `customerExperienceHub` (same SCSS, trimmed): banner on the default dept backdrop, Welcome card Tool Viewer (`title`/`subtitle` props), **Tools named by Albert** (root-site pages open in a new tab: Accidents & Emergencies = `Motor-Vehicle-Accidents.aspx`, Dispatch Alerts, Hotels & Meals = `Hotel-Meal-Business-Expenses-for-Drivers.aspx`, Log Lost Item = the compass New Lost Item list form (moved off the CX hub on 2026-10-29: Dispatch logs lost items, CX does not), Rebills, Vehicle Service = `Garage-Directory.aspx` (Albert to confirm); Driver Directory opens the Outsource Contact Cards, the live vendor directory (the legacy `/sites/Dispatch` `Driver Directory` list at `Lists/Test Driver Directory` froze on 2026-08-25 when the Masterlist + Coverage lists replaced it, and it holds vendor account passwords, so never embed it; Dylan or Tommy are supplying Dispatch's own driver directory, per Albert 2026-11-03, re-point the tile then); **Zones & Rosters** (2026-11-18, one tile replacing Zones & Coverage and Roster & Extensions; `components/ZonesRoster`) renders the `/sites/Dispatch` `Dispatcher Schedule` list as one table with a dark band per Area Coverage (dispatcher + shift chips, band order = `Sort Order`, i.e. Albert's sheet order; a table since 2026-11-22 because the earlier cards came out uneven) plus an Outsource dispatchers table; **On Leave** (Albert 2026-11-25, optional `On Leave` Yes/No column on the Dispatcher Schedule, the list Albert meant): a dispatcher on vacation keeps their row under their zone, greyed, with an "Unavailable (on leave)" badge and muted shift chips, so nobody edits them off the roster and back on; Albert does not want the Excel shown, so the data lives in the list (seeded from his OneDrive `Dispatcher Hours Schedule.xlsx` by `scripts/dispatch-hub-seed/seed_dispatch_lists.py`; a MAP of zones stays Albert's long-term wish; the old Outsource Vendor Coverage view embed and the root `Extension List.pdf` embed, UniqueId `dc8d7342-14ca-420a-b9b4-52a61e8a6ba8`, are gone for good); **Weekend Sign-Up** (2026-11-18) renders the `/sites/Dispatch` `Dispatch Weekend Calendar` list through the CX `WeekendCalendar` component (its `loadShifts` prop; `Team` = the four sheets of Albert's `Weekend Calendar 2026.xlsx`: Dispatch / Next Days / Outsource / Outsource/Dispatch; a row with a blank Dispatcher renders "Open slot"; the same seed script loads the Jul-Dec 2026 sign-ups and every 2027 slot; the OneDrive embedview of the workbook, sourcedoc `854BA120-9D5A-43C9-B446-EFC102744E36`, is gone); since 2026-11-19 it is the actual SIGN-UP SHEET: the component's optional `signUp` prop (an `IWeekendSignUp` controller built in `DispatchHub.tsx` from `services/weekendSignUpService.ts`, user = `pageContext.user` display name + email passed as web part props) puts a gold Sign up button on every future open slot (writes the viewer's display name into Dispatcher and their login into the optional `Signed Up By` text column, re-reading the row first and updating with its etag so a second taker gets "Someone just took this slot"), a **Request to drop** button on the viewer's own rows (identity = `Signed Up By` login, else exact name match for rows Albert typed) that only sets the optional `Drop Requested` Yes/No column and shows a "Drop requested" badge: per Jackie 2026-11-20 nobody edits another person's bid and nobody removes their own, a manager clears the name and the flag in the list (a Power Automate flow on item modified where Drop Requested = Yes should email the approvers; Albert to pick Dispatch Managers vs Team Leads), an "Open slots only" toggle (hides taken and past rows and the days and weekends they empty), a "Your shifts" line and the month's open count; Albert's rule is enforced in `signUpBlockReason`: one shift per month per Team, lifted in the last week of the prior month (first come, first served), overridable by editing the list; past empty rows read "Not filled"; **On Leave on the calendar** (built 2026-11-25 before the user worked out that Albert meant the roster, see Zones & Rosters; kept because it costs nothing and only switches on if the weekend list ever gets an `On Leave` Yes/No column, which it is NOT expected to): a dispatcher on vacation stays on the calendar for that day with a grey "Unavailable (on leave)" badge instead of being removed, sorted under the day's working rows, left out of the shift counts, the "Your shifts" line, the one-per-month rule and the Request to drop button (the CX list can add the same column and gets the same rendering); the CX calendar passes no `signUp` and only gains the toggle; Siyam and Albert edit both lists and "Open full" on either tool opens the list; both read through `dispatchHub/services/spConfig` (`/sites/Dispatch`, initialized in `onInit`) with columns resolved by display name (`services/fieldNames.ts`); Procedure Guides is an inline link list (Delays and Interruptions, Driver Transfers, Driver Phone Fixes, Wheelchair & Oversized Wheelchair Vehicles, Pearson pre-arranged pickups) until a Dispatch index page like `Procedure-Guides(CS).aspx` exists; Daily Checklists is unwired, no source found in SharePoint; **SPRQ Dispatch** is an unwired tile too: Albert wants Dispatch's own processes for SPRQ accounts there and said on 2026-10-28 that the content does not exist yet, so a card linking the SPRQ client pages (William Osler, Trillium, SickKids, Georgian College) was built and removed, do not bring it back; Albert crossed out Vivetta Updates and Who to Contact; Albert's 2026-11-03 review of the rest: Rebills "not 100% sure" (unconfirmed, left wired), Dispatch Alerts content will keep evolving on its root page, Procedure Guides stay until Albert updates the procedure pages themselves, Accidents & Emergencies stays as is, the Garage Directory page behind Vehicle Service should eventually be made "much better" but the user said on 2026-11-03 to leave it as is for now), team card via Show In Dept Team + `getDepartmentMatchNames('Dispatch')`, sidebar = Tools + Rise Hub (the same Viva Engage community feed the CX hub embeds, same crop offset) + Breaks & Sick Calls card (Siyam 905-550-2732 primary, Albert 905-621-6844 backup since 2026-11-19; Siyam's number came from the user, it is on file nowhere else (Employee Highlight / Tracker hold a phone SYSTEM, his signature only has the office line); the legacy root `Dispatch-Department-Page.aspx` carries a fuller Dispatch breaks policy and Scott M as the sick-call contact, deliberately not carried over); no SPRQ / Team Lead hub tiles, no updates card (the public page carries `Dispatch Public` announcements) |
| Dept Hubs x4 (private, mock) | `accountingHub/` `humanResourcesHub/` `businessDevelopmentHub/` `fleetHub/` | pages TBD (`AccountingHub.aspx` etc. on compass; FleetHub must move to a Fleet-only site before real docs, per Jackie: fleet docs stay private from Dispatch) | generated clones of the sprqHub skeleton (updates card via `useAnnouncements('<Dept> Private')`, 3 unwired placeholder tools, team card via Show In Dept Team + `getDepartmentMatchNames`); no data wired yet; import `departmentPublicPage/services/DepartmentConfig`; rebuild each as a CX-layout copy the way `dispatchHub` was when its department is ready |
| All About the Company (public) | `aboutCompany/` | pages TBD, one per section via the `section` web part property (`MissionVisionValues.aspx`, `CompanyHistory.aspx`, `SeniorLeadership.aspx`, `QualityManagementSystem.aspx`; 'all' renders the original single page) | MVV as the branding team's own 1-pager images (bundled assets from the Management toolkit; full text kept sr-only for AODA) + video slot (`videoUrl` web part property; launches 2026-09-14) + History placeholder + senior leadership derived from Employee Highlight `Management` department tags (Management-only rows sort first as executives) with short bios via optional `LeadershipBio` column (pending creation; defensive separate read) + Leadership Updates via the Announcements list (`Page=Leadership` choice value pending) + QMS section (ISO 9001:2015 statement, Quality Policy, objectives, why-unique + 3 docs from the compass 'Quality Management System' folder by UniqueId, H&S-style Tools viewer); reads via `employeeDirectory` spConfig + `rapidCityHomepage` announcements service |
| Outsource Contact Cards | `outsourceContactCards/` | `/sites/compass/SitePages/OutsourceContactCards.aspx` (LIVE in the nav's Contact Cards dropdown; an "In development - do not use" notice sits under the nav until the `showDevelopmentNotice` web part toggle is switched off on the page, no deploy needed) | reads `/sites/Dispatch`: `Outsource Providers Masterlist` joined to `Outsource Vendor Coverage` (one row per vendor per zone; VendorRef lookup; orphan coverage rows become standalone cards; manager view bridged via coverage `OldDirectoryID`; a viewer counts as a manager when `currentUserHasPermissions(ViewListItems)` on the Manager View list says so, resolved once in `fetchVendors`, so lock that list down to managers with unique permissions, the render guard is not the boundary); "If Unavailable: Alternatives" panel beside All Dispatch recommends vendors sharing the active zone's cities, each with the vehicle icons of the coverage that reaches them; its vehicle chips start on the open company's own vehicle type when the active coverage lists exactly one (a sedan taxi company's backups start on Sedan), the grid's vehicle filter wins when set, and a chip the dispatcher picks (Any vehicle included) sticks across alternative hops until they return to the grid (`altVehicle` null = no pick yet); the vehicle filter adds a synthetic `Wheelchair (any)` choice matching every wheelchair variant; `VehicleIcon` maps every list choice (an unmapped one would silently show a car); legacy Driver Directory no longer read; **Province** filter first in the filter bar (Masterlist `ProvinceState`, defaults to Ontario, Clear filters returns to Ontario, standalone coverage rows have no province and always pass); the open card is mirrored in the URL (`?vendor=<id>`, `history.replaceState`) and reopened after a refresh once the directory loads; alternatives get vehicle chips ("Any vehicle" plus every vehicle at least one alternative can send, so no chip is a dead end; Wheelchair (any) once two wheelchair kinds are on offer; tried limiting them to the open company's own vehicles and reverted, since the A1 Taxi card then could not narrow to the wheelchair companies it listed) that narrow the list BEFORE the five-company cap, seeded from the grid's vehicle filter when a card is opened from the grid and carried from card to card through alternatives; alternatives show each company's number as a `tel:` link beside the company button (the card is the `li`); the CX **Address Directories drawer** is mounted here too through `ResourcesDrawer`'s `tabs` prop, limited to Airports / Train Stations / Hospitals / Schools (SiteResources on IntranetRedesign via the Contact Cards SPFI, so viewers need read access there); the CX **Email Templates drawer** is mounted the same way through its `tabs` prop with three vendor-facing tabs (Booking = `Vendor Booking`, Trip Changes = `Vendor Changes`, Cancellations = `Vendor Cancellation` in the `EmailTemplates` list), the passenger-facing CX categories stay off this page, and the Copy button prefills the Outlook subject from the row's `Subject` column; Masterlist `AccountNumber` shown above the dispatch number (Dispatch asked; the Masterlist has no password column); a zone's `VehicleOverride` replaces the Masterlist vehicles only when it differs; `ActiveYN` unchecked hides the vendor and its coverage; **Compliance Documents** section (managers only, 2026-11-19, `components/VendorDocuments.tsx`): Jackie's `Vendor Compliance Documents` library on `/sites/Management` holds one folder per vendor named `<Vendor> (<City>) - <ERP id>` with four subfolders (Business Licence, Certificate of Insurance, Contract - Agreement, WSIB Clearance); the card matches the folder by the Masterlist `ERPDriverID` (`field_1`, the suffix) through `services/vendorDocumentsService.ts` (one folder listing per page load via `Web([sp.web, MANAGEMENT_SITE_URL])`, then that vendor's subfolders expanded with files), lists each category's files with Open links and a link to the folder, says "None on file" per empty category, "No documents folder" when no folder carries the id, and "cannot open the library" on 401/403/404 (the library follows the Management site's permissions, which is the real boundary; the manager section itself is gated by the Manager View list); no link column anywhere; imports `AccordionSection` from customerContactCards |

Cross-page coupling to remember:
- **`Navigation` (in rapidCityHomepage) imports from `customerContactCards`** (`NotificationBell`, `useSearchCustomers`) **and `outsourceContactCards`** (`useSearchVendors`) plus `WeatherWidget`. Every page that renders Navigation transitively depends on both Contact Cards web parts. The nav search bar renders ONLY on the two card pages (`activePage` contactCards/outsourceCards) with a typeahead over that page's own data (customers vs vendors, via `onCustomerSelect`/`onVendorSelect`); all other pages have no nav search. "Contact Cards" in the nav is a dropdown (Customer / Outsource); "All About the Company" is a section dropdown linking one PAGE per section (CompanyHistory / SeniorLeadership / MissionVisionValues / QualityManagementSystem .aspx on compass, each hosting aboutCompany with its `section` property; disabled until launch); Health & Safety exists but is greyed until launch; HR Support is LIVE. Department Hubs: Customer Experience, Dispatch (since 2026-11-18), Human Resources and Information Technology are live, the rest stay `#` (greyed). Employee Support gains a **Management Site** link only for viewers who can open `/sites/Management` (`fetchSiteAccess(url)` in `services/managementAccessService.ts`: `currentUserHasPermissions(ViewPages)` via `Web([sp.web, url])` on the Contact Cards SPFI, sessionStorage caches only a real answer or a 401/403 under `rct-site-access:<url>`, fails hidden; `hooks/useSiteAccess.ts` wraps it as checking / allowed / denied for any site and gates the public Dispatch page's hub button through `DepartmentConfig.accessSiteUrl`). `employeeDirectory` now initializes the Contact Cards SPFI like every other Navigation host. Vivetta (Palantir Foundry, external) is LIVE: gradient-mark + label item beside Home (plus a mobile drawer entry), opens in a new tab - NOT a dropdown item, per IT.
- **`Footer` -> `FeedbackModal` -> `FeedbackService` -> SiteFeedback list.** FeedbackService reuses the Contact Cards SPFI (same site), so any web part with a Footer must initialize that SP config in `onInit()` (the hubs call `initializeFeedbackSP`). If feedback submit fails, check that init, then the browser console (`[SiteFeedback] submit failed` logs the real error): a 403 means the viewer has no Contribute right on the IntranetRedesign list (grant it on the list, not the site); `Title`/`SourcePage` are 255-char single-line columns, so `feedbackSourcePage()` drops Teams/Outlook tracking tokens from the URL rather than lose the submission.
- **`itHub` imports `DEPARTMENT_CONFIGS` from `departmentPublicPage/services/DepartmentConfig`** (single source of truth for the IT AAD group GUID) and the IT banner asset from `departmentPublicPage/assets`. Renaming/moving DepartmentConfig breaks itHub.
- **The Dispatch hub and the four mock dept hubs also import from `departmentPublicPage/services/DepartmentConfig`** (`getDepartmentMatchNames` for their team filters), widening that same coupling.
- **`dispatchHub` imports from `customerExperienceHub`**: the `WeekendCalendar` component (generic since 2026-11-18 via its `loadShifts` prop; `fetchWeekendShiftsFrom` in `services/weekendCalendarService.ts` reads any list of that shape) and `services/listFields.ts` (`getListFields` / `resolveField`, which match columns by display OR internal name and skip hidden and read-only fields: renaming Title to "Dispatcher" also renames its computed LinkTitle twins, which bit the seed script on 2026-11-19). Changing the CX calendar's row shape changes the Dispatch one.
- The hub pages (CX, SPRQ, Trainers, Team Lead, Training, IT) share the same layout DNA: full-bleed Navigation, a grid `main + sidebar` that collapses at 1100px, a dark "Tools" panel, and a Footer. `trainersHub` or `sprqHub` is the cleanest reference; `itHub` is a deliberate structural copy of `customerExperienceHub` (banner, Tool Viewer, team card) with an access gate in front.

## SharePoint / Microsoft 365 specifics

**Sites** (all under `https://rapidcitytransport.sharepoint.com`):

| Site | Holds |
|---|---|
| `/` (root) | Employee Highlight list |
| `/sites/Management` | Employee Tracker list |
| `/sites/IntranetRedesignSharepoint20` | Contact Cards data + SiteFeedback (the "Protocol Book" site) |
| `/sites/CSQCLeads` | Trainee Progress + TL Assignments (embedded via iframe in hubs, not PnP) |
| `/sites/RCT-ITTeam` | Private IT group site: `Documents` library (IT Team Hub categories/recent, IT Support guide docs) + team notebook |
| `/sites/CustomerService576` | CX Hub + SPRQ Hub pages; `SPRQ Tools` list (the CX hub SPFI) |
| `/sites/Dispatch` | Outsource Providers Masterlist + Outsource Vendor Coverage (Outsource Contact Cards); `Dispatch Weekend Calendar` + `Dispatcher Schedule` (Dispatch Hub; created and seeded 2026-11-19); `Zones` (ERP zone reference, not read by code); the frozen legacy `Test Driver Directory` (never embed) |

**Lists** (titles are exact; defined as `LIST_TITLE` in each web part's `services/fieldNames.ts`):

| List title | Site | Access | Used by |
|---|---|---|---|
| `Protocol Book Draft2` | IntranetRedesign | read | Contact Cards protocol book |
| `PB Instruction Blocks Test` | IntranetRedesign | read | Contact Cards instruction blocks |
| `SiteResources` | IntranetRedesign | read | Contact Cards resources drawer (Address Directories on both card pages). Optional `Archived` Yes/No column (2026-11-23, asked by Jackie after an agent followed a stale Auto Alert instruction): archived rows stay in the list for the record, are hidden from agents, and show to managers (viewers who can open `/sites/Management`, via `useSiteAccess`) under a collapsed "Archived / Managers only" heading at the bottom of the tab, struck through; resolved by display name so a list without the column just has nothing archived |
| `EmailTemplates` | IntranetRedesign | read | Email templates drawer on BOTH card pages: `Category` picks the page (Booking / Dispatch Alerts / Reminder Call = Customer Contact Cards; Vendor Booking / Vendor Changes / Vendor Cancellation = Outsource Contact Cards), `Body` rich text, `IsActive`, `CcRecipients`, optional `Subject` (prefills the Outlook subject; selected only if the column exists). The three vendor rows (IDs 31-33) were seeded via the Graph app on 2026-10-28 with the Vendor values typed in; the Category choice column and the Subject column still need the user to add them in SharePoint (the app gets 403 on list schema changes) |
| `ContactCardNotifications` | IntranetRedesign | read/write | NotificationBell |
| `ContactCardNotifReads` | IntranetRedesign | read/write | NotificationBell read-state |
| `SiteFeedback` | IntranetRedesign | write | Footer feedback modal (every page) |
| `Employee Highlight` | root | read | Employee Directory + CX Hub team section |
| `Employee Tracker` | /sites/Management | read | Department page leaders |
| `CX Daily Task List` | /sites/CustomerService576 | read; leads add + recycle rows | Daily Task tool on the CX and SPRQ hubs: `Group` (Checking / Booking / SPRQ), `Task`, `Agents` (single line of TEXT, the generator refuses a people picker), `Date` (date only, written at local noon). Columns resolved by display name in `dailyTaskService.ts`. Roster inputs: `CX Task Roster - Checking`, `CX Task Roster - Booking`, `SPRQ Task Roster` on the same site |
| `SPRQ Tools` | /sites/CustomerService576 | read | SPRQ Hub Tool Viewer: Client Accounts, Master Lists, Booking Forms (`Title`, `TOOL` choice, `URL`, `Active`) |
| `Dispatch Weekend Calendar` | /sites/Dispatch | read + row updates (Siyam + Albert edit; viewers write only their own sign-up and drop request) | Dispatch Hub Weekend Sign-Up: `Title` renamed Dispatcher (NOT required; blank = open slot), `Date` (date only), `Team` choice (Dispatch / Next Days / Outsource / Outsource/Dispatch), `Shift` text; optional hub columns `Signed Up By` (text), `Drop Requested` (Yes/No, default No) and `On Leave` (Yes/No, default No; a ticked row keeps the dispatcher listed that day as "Unavailable (on leave)"). Columns resolved by display name (`dispatchHub/services/fieldNames.ts`). Created by hand and seeded 2026-11-19 (`scripts/dispatch-hub-seed/seed_dispatch_lists.py --apply`) |
| `Dispatcher Schedule` | /sites/Dispatch | read (Siyam + Albert edit) | Dispatch Hub Zones & Rosters: `Title` shown as Dispatcher, `Team` choice (Dispatch / Outsource), `Shift` PLAIN multi-line (one shift per line), `Area Coverage` text, `Sort Order` number, optional `On Leave` Yes/No (default No; ticked = the dispatcher stays under their zone as "Unavailable (on leave)"). Created by hand and seeded 2026-11-19 with the same seed script |

`SiteFeedback` columns (created manually, see `FeedbackService.ts`): `Title` (page identifier), `Description` (multi-line), `Urgency` (Choice: Critical/High/Medium/Low), `SourcePage` (full URL, used to route to the page owner). For any other list's columns, read that web part's `services/fieldNames.ts` (internal names) and `fieldLabels.ts` (display names).

**Graph**: only `departmentPublicPage` uses it. `useDepartmentMembership` posts to `/me/checkMemberGroups` to gate the "View Department Resources" button by AAD group membership; it fails safe to hidden. Requires `GroupMember.Read.All` approved in **SharePoint Admin -> Advanced -> API access**. As of 2026-11-18 every `groupId` in `DepartmentConfig` is still a placeholder, so NO page is Graph-gated (a placeholder means "show the button"); a config's optional `accessSiteUrl` gates the button through `useSiteAccess` (a PnP permission probe on that site, no admin approval needed) instead, and Dispatch is the first to use it.

**Permissions**: all data access is delegated (runs as the signed-in user). No app-only, no stored secrets. A page works for a user only if they have list access on the relevant site.

## Power Automate flows

**No Power Automate flows are referenced anywhere in this repo** (no flow IDs, webhook URLs, `logic.azure.com` calls, or environment manifests). Two integration points likely have flows behind them in the tenant that are NOT visible from the code:

- The **Passenger Feedback Form** (a Microsoft Form, URL hardcoded in `customerExperienceHub`) may trigger a flow on submit.
- The **SiteFeedback** list (`SourcePage` column exists "to route to the page owner") may have a flow that emails owners on new items.

One flow is live in the tenant for the compass `Incident Reports` list (built by the user in the portal, not in this repo): **Incident Reports - Notify HR on new report** (trigger: item created -> email the HR mailbox; its "Review it" link should point at `IncidentReview.aspx`). The former **Incident Reports - Release to Health & Safety** flow is RETIRED along with the H&S mailbox (turn it off in the portal); `ReleasedToHS`/`HSNotified` columns are unused and may be deleted, and the code tolerates either.

**TODO: ask user** to confirm and document any flows (trigger, ordered actions, what they read/write, environment). Until then, treat flow behavior as unknown.

Claude **cannot create or edit Power Automate flows programmatically**. When a change involves a flow, write the change as plain-English steps (trigger, each action in order, fields/expressions) for the user to apply in the Power Automate portal, and offer to update this section once they confirm.

## Coding standards (always apply)

### AODA / WCAG 2.1 Level AA (legal requirement in Ontario)

Walk through this list in your head before declaring any UI task done:

- **Semantic HTML over styled divs.** Use `<button>`, `<a>`, `<nav>`, `<ul>/<li>`, headings in order. A clickable div is a bug.
- **Keyboard**: every interactive element reachable by Tab and operable with Enter/Space. If you must put a handler on a non-button, it needs `tabIndex={0}`, `role`, and an `onKeyDown` for Enter/Space, not just `onClick`.
- **Screen readers**: icon-only buttons need `aria-label`. Modals/dialogs are labelled by their title (`aria-labelledby`). Decorative icons get `aria-hidden="true"`. Status regions use `aria-live`.
- **Contrast >= 4.5:1** for text. Use the accessible token rows below, not raw brand hex, when text sits on white or on brand blue.
- **Never convey information by color alone** (status badges carry a text label, not just a color; the dot is decorative).
- **Never remove focus indicators.** Use the shared focus mixin in `_rct-components.scss` (`%focus-ring`). Do not set `outline: none` without a visible replacement.
- **Do not trap focus** in custom modals beyond standard dialog behavior.

### Responsive design (works on every device, mobile included)

Non-negotiable: it works AND the code stays clean. If a responsive fix doubles the code, the wrong tool is being used.

- **Mobile-first thinking, but the hard rule on THIS codebase is: a desktop layout that is already approved must not change.** Make mobile fixes inside `@media (max-width: ...)` blocks. Standard breakpoints: `640px` (phone), with `600 / 480 / 400px` for finer steps. The only edits allowed in base (non-media-query) styles are non-visual overflow guards: `min-width: 0` on flex/grid children, `overflow-wrap: anywhere`, `max-width: 100%` / `height: auto` on media.
- **No hardcoded widths** that cannot shrink. Collapse multi-column grids to 1 or 2 columns on phones.
- **Touch targets >= 44px** on phones. Inputs use `font-size: 16px` to stop iOS auto-zoom.
- **Never ship a separate `<MobileX>` component.** Use breakpoints on the existing one. If something genuinely cannot work in one component, share state via a hook and duplicate only the JSX shell, never the logic.
- Test at 375px (iPhone SE) in your head before declaring done. There is no device render locally; verify structurally with `npm run build` and a diff that confirms changes sit inside media queries.
- Fluent v8 `Dialog`/`Callout` size comes from JS props (`minWidth`, `directionalHint`), not CSS; making those responsive needs a small `.tsx` change or a media-query `:global(.ms-Dialog-main)` override.

### DRY, pragmatically

Three similar lines is fine. Extract on the third or fourth duplication, not the second. Do not introduce abstractions on speculation. **Match the existing pattern before inventing a new one** (look at a sibling web part first).

### Project-specific conventions

- **Web part shape**: `XxxWebPart.ts` (entry) + `components/Xxx.tsx` (default-exported React root) + `components/IXxxProps.ts`. Editable hero/banner text is a web part property (property pane), not hardcoded.
- **Data**: per-site SPFI singleton in `services/spConfig.ts` (`initializeSP`/`getSP`); one `*Service.ts` per list; list/field names centralized in `services/fieldNames.ts`. UI reads through a `hooks/use*.ts` hook, not directly from a service in the component.
- **Styling**: SCSS modules. Every module starts with `@import '../../theme/themeVariables.module.scss';` and component modules also `@import '../../theme/_rct-components';`. Reference colors as `var(--rct-*)`, never raw hex. CSS Modules scope class names; a global selector is a smell.
- **Generated files**: `*.module.scss.ts` are generated by the build. Do not hand-edit them (the build regenerates the class-name hashes).
- **No toast library**; status is shown inline / via Fluent components and `aria-live`.

### No em-dashes in user-facing strings

Use plain hyphens (`-`) or restructure with a colon. Em-dashes (and en-dashes) read as AI-generated and the user has explicitly flagged this. Applies to rendered text, aria-labels, and anything a person sees.

### Comments: only WHY, never WHAT

Identifiers explain what; comments explain only non-obvious why (a hidden constraint, a workaround, a subtle invariant). If deleting a comment would not confuse a reader, do not write it. The repo was recently scrubbed of iteration-era WHAT comments; keep it that way.

## Things to NOT do

- Do not force-push or run destructive git (`reset --hard`, `clean -fd`, branch deletion) without an explicit ask. Branch before committing on `main`.
- Do not commit secrets or personal config: `config/serve.json` (tenant URL), `.env`, `local.settings.json`.
- Do not add Fluent UI v9 or any new component/CSS library.
- Do not strip the `--max-old-space-size=8192` flag from build scripts.
- Do not bypass accessibility for styling convenience (removing focus rings, color-only status, click-handlers on divs).
- Do not change the desktop layout when doing responsive work (max-width queries only).
- Do not reintroduce the old palette tokens (`--rct-brand-green`, `--rct-brand-teal`, `--rct-teal-accessible`, `--rct-green-accessible`); they are gone on purpose.
- Do not hand-edit Power Automate (you cannot); describe the change in plain English instead.

## Common workflows

- **Add a web part**: scaffold with `yo @microsoft/sharepoint` or copy a sibling folder; register the bundle in `config/config.json`; import the shared theme SCSS; reuse `Navigation` (with the right `activePage`) and `Footer` instead of building new chrome; in `onInit()` call the relevant `initializeSP` (and `initializeFeedbackSP` if the page has a Footer).
- **Add a list-backed data source**: set the site URL in a `services/spConfig.ts`; add `LIST_TITLE` + internal field names to `services/fieldNames.ts`; add a `*Service.ts` that does `getSP().web.lists.getByTitle(...).items...`; expose it through a `hooks/use*.ts`; consume the hook in the component.
- **Add a list column**: add its internal name to `services/fieldNames.ts`, include it in the service `select(...)`, extend the TypeScript model/interface, then render it. Remember the column must also exist on the SharePoint list.
- **Make a page mobile-ready**: see Responsive design above. Add `@media (max-width: ...)` blocks; never touch base desktop rules except the allowed overflow guards.
- **Wire a new Power Automate trigger**: you cannot do this in code. Write the trigger + ordered actions in plain English for the user, and note which list/column or form drives it.

## Where to find things fast

- Standard card pattern: `customerContactCards/components/CustomerCard`
- Shared nav (and its `activePage` prop): `rapidCityHomepage/components/Navigation/Navigation.tsx`
- Footer + feedback flow: `rapidCityHomepage/components/Footer/` and `services/FeedbackService.ts`
- Theme tokens: TS at `rapidCityHomepage/theme/ThemeTokens.ts`, SCSS at `theme/themeVariables.module.scss`, focus mixin in `theme/_rct-components.scss`
- Hub layout reference (grid + sidebar + Tool Viewer): `trainersHub/` or `sprqHub/`
- PnP service + singleton pattern: any `services/spConfig.ts` plus a `*Service.ts`
- List + field names: `services/fieldNames.ts` in the relevant web part
- Graph group gating: `departmentPublicPage/components/DepartmentPublicPage.tsx` (`useDepartmentMembership`)
- Per-department config (contact, group IDs, resource URLs): `departmentPublicPage/services/DepartmentConfig.ts`. Public pages deliberately share one primary-blue accent (hero scrim, CTA, links); only the text and the backdrop image differ per department
- Bundle registration: `config/config.json`
- Responsive examples: the `@media (max-width: ...)` blocks at the bottom of each hub `*.module.scss`

## Styling conventions and brand colors

- SCSS modules must `@import` the theme variables (and `_rct-components` for shared layout/focus). Reference `var(--rct-*)`, not raw hex.
- CSS custom properties are injected at the React root via `getThemeCssVariables()`.
- Primary brand is **blue + gold**, not the old teal/green palette.

### Brand colors (2025 refresh)

| Token                    | Hex     | Use                                  |
|--------------------------|---------|--------------------------------------|
| `--rct-primary`          | #1F4C7F | Primary blue (AAA on white)          |
| `--rct-brand-gold`       | #D29F1C | Primary button background            |
| `--rct-text-primary`     | #262931 | Darkest text / button text on gold   |
| `--rct-blue-accessible`  | #187389 | Links / interactive accents (AA)     |
| `--rct-gold-accessible`  | #8A6A0C | Gold text on light backgrounds (AA)  |
| `--rct-gold-light`       | #E8B832 | Gold text on dark backgrounds (AA)   |
| `--rct-text-secondary`   | #4A5568 | Secondary body text (AAA)            |
| Light gray surface       | #F8F8F8 | Page / card background               |

Button conventions:
- **Primary button** = gold background (`--rct-brand-gold`) + navy text (`--rct-text-primary`) = 6.06:1 (AA)
- **Secondary button** = blue background (`--rct-primary`) + white text

Decorative-only color must never carry information by itself. Naming trap: `--rct-brand-blue` is the decorative light blue #62A9B8 (2.65:1), NOT the primary; #1F4C7F is `--rct-primary`.

## Gotchas

- Node 17, 19, 20+ fail the install; match the `engines` field.
- Bundle OOMs without the 8 GB heap flag; do not strip it from the npm scripts.
- Fluent UI v9 is not installed and must not be added.
- Serve dying on startup usually means an orphaned node process is holding port 4321 (closing the terminal does not kill it on Windows): run `npm run free-port`, then serve again.
- `gulp serve` against the hosted workbench needs a tenant URL in `config/serve.json` (each dev sets their own; do not commit personal tenant URLs).
- `Navigation` depends on `customerContactCards`; a page that shows the nav but does not init that SP config will have a broken search/notification bell.
- Employee data moved: the directory now reads `Employee Highlight` on the root site, while the Department page still reads `Employee Tracker` on `/sites/Management`. Do not assume one list.
