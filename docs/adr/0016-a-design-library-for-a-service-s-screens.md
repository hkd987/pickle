# 16. Screens from the contract, drawn by a design library a project can replace

Status: accepted. The UI that ADR 15 was the first step toward.

## Context

A service pickle builds has a typed client (ADR 15), but no one can use the service without
writing a UI for it, and a hand-written UI drifts from the service just as hand-written types did.
The PRD names standards that are "built in … from a versioned profile that an organization can
replace with its own"; an organization's look and its design system are such a standard. So a
service needs screens that come from its contract, and an organization needs to draw them with its
own design library, without forking pickle or editing generated code.

The model writes three things (ADR 2): logic bodies, rule trees and step definitions. Screens are
not among them, so they must be written once, by hand, and reviewed once.

## Decision

1. **The contract says what a new record may be given, and what a machine allows.** A create
   call's input fields carry the field's own `limit`, and the `start`, `atLeast`, `atMost` and
   `notBlank` its setting gives (`features/fields.feature`); a transition call carries `moves`, its
   machine's transitions. The screens check a form with these before they send it, so a person
   learns what is wrong before the service refuses it, and the service still checks everything.

2. **The screens are pickle's UI library, `packages/ui`, written by hand.** It is copied into every
   service build at `lib/ui`, as the runtime is (ADR 4), and has no dependencies. It draws, from the
   contract alone:
   - for each entity: a list, a page at a time, with a filter for each link; a form to create one;
     and a page for one record, with its fields, a button for each move its machine allows from
     where it is, a form or a button for each operation on it, and the records that link to it;
   - for the operations on their own: a form each, and what each gave back;
   - a box to sign in with a token, when any call needs a signed-in caller.

   Every call goes through the service's typed client, so the screens and the service cannot
   disagree about a path or a type, and every refusal is shown in the words the service gave:
   `Refused: project archived.`, a problem beside the field it names, or the roles a call needs.

3. **A design draws the screens, through a port.** The `Design` interface (`packages/ui/src/
   design.ts`) has one part for each thing a screen shows: a frame, a screen, a section, a table,
   a form, a field, a text, a number, a choice, a toggle, a button, a link, a badge for a state, a
   notice, a pager. Each takes what to show and gives back a DOM element, and the design gives the
   CSS it needs. The screens decide what is shown and what each control does; the design decides
   only how it looks. The parts are plain DOM, not a framework's components, so a design can be
   plain HTML and CSS, an organization's own classes, or web components. The UI library's own
   design is `plain`.

4. **A project replaces the design as it replaces any adapter (ADR 8).** `"adapters": ["design"]`
   in pickle.json binds the module `adapters/design.ts`, which exports `design`, a `Design`. The
   build copies it byte for byte, and the screens draw with it instead of `plain`. The typecheck
   gate refuses a design that does not fit the port.

5. **The service serves its screens at `/ui/`, from the same origin as its routes.** A build of a
   service with at least one call writes three files by template: `src/ui/index.html`, the page;
   `src/ui/main.ts`, which mounts the screens with the contract, the client and the design; and
   `src/ui/contract.ts`, the contract's records and calls as data. The main file imports the page
   and hands it to `runMain`, and the profile's HTTP server serves it: Bun bundles the page and its
   scripts on the first request, and serves them as built. The HTTP port takes the pages to serve,
   so this is version 3 of the port contract. A service with no calls has no screens.

6. **Signing in stays the service's.** The screens keep a pasted token for the browser tab and
   send it with every call; the service checks it, as it checks any caller's. A sign-in flow with
   an identity provider belongs to the deployment, in front of the service.

## Consequences

- Every service with calls can be used by a person the moment it is built, and its screens change
  when its contract does, with nothing to keep in step by hand.
- An organization keeps its design system in one module per project, reviewed and versioned with
  it; the screens' behaviour, and what they check, stay pickle's.
- A design library made of a framework's components, React's say, does not plug in as it is: it
  needs a thin module that renders each part into a DOM element. That is the price of a port that
  every design can meet.
- The screens are one layout for every service: lists, forms and pages. A service that needs
  another workflow on screen still needs its own UI; it can use the typed client, and copy the UI
  library as a start.
- The screens are proven in a real browser against running services on Postgres
  (`packages/e2e/test/ui-acceptance.test.ts`): team-tracker on the default design, todo on a
  second one, and lending, whose field settings the forms check before they send. The UI library's
  words and checks have unit tests of their own. [docs/acceptance.md](../acceptance.md) lists
  what the tests check and what they found.
