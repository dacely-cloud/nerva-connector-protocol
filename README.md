# Nerva connector protocol

The wire protocol that Nerva Connector and the Nerva backend share: device identity and signature purposes,
enrollment, pairing and unpairing, file and upload jobs, execution input and interactive sessions, joint
workspace publication, admission migration, host observation and system specification. Each message has its
types, a strict codec and, where it is signed, its canonical transcript.

Both sides import the same modules, so a message one side signs is the exact message the other side verifies.
Signed proofs take the signing key and the verifier from the caller through `identity/PurposeSignature.js`, so each
side keeps its own key implementation while the payload bytes come from one shared transcript.

## Use

```ts
import { ExecutionLane } from 'nerva-connector-protocol/execution/ExecutionLane.js';
import { SignaturePurpose } from 'nerva-connector-protocol/identity/IdentityFormat.js';
```

Every module under `src/` is exported at the same path with a `.js` extension. The package ships compiled
JavaScript and type declarations in `dist/`, which is committed, so it installs from a GitHub tarball without a
build step:

```json
"nerva-connector-protocol": "https://codeload.github.com/dacely-cloud/nerva-connector-protocol/tar.gz/<commit>"
```

Exact quantities (sequences, revisions, byte counts, timestamps) are `bigint`. A type that carries one takes an
`Integer` parameter that defaults to `bigint`, so the device and backend write `ConnectorHostStatus` while the Nexa
gateway, whose JSON writes those quantities as decimal strings, uses the same declaration as
`ConnectorHostStatus<string>`. The gateway contract in nexa-protocol is built from these types and never declares
them a second time.

## Host tool arguments

`protocol/ConnectorHostArgumentContract.js` declares the argument object of every native host tool once: field names,
JSON types (decimal strings for exact quantities), required fields, mutually exclusive modes such as executable with
arguments versus shell with command, and bounds. `protocol/ConnectorHostArgumentValidation.js` checks arguments against
them and returns the first violation as a message that names the field and never repeats a supplied value.
Nerva Connector enforces these contracts on every call, and a client checks them before submitting so a malformed call
fails at once instead of after a round trip. `protocol/ConnectorHostArgumentShape.js` renders the compact notation a
model reads (`{path,additionalPaths?:[text],follow?:bool}`) and `protocol/ConnectorHostArgumentSchema.js` the JSON Schema for MCP
discovery.

### Reading several paths

`file_stat`, `directory_list` and `file_read` accept a required `path` and an optional `additionalPaths` array.
Each path follows the same nonempty text rules. The transport's `directoryEntries` budget counts the
first path and every additional path, including duplicates. The same `follow` option applies to every
stat, and the same `offset` and `maximumEntries` apply to each directory. When listing several
directories, each gets at most `floor(directoryEntries / pathCount)` entries. Omitting
`maximumEntries` uses that share. Each directory has its own `nextOffset` for continuation.

For a grouped `file_read`, the same decimal `offset` and integer `maximumBytes` apply to every file.
The files share the transport's `outputBytes` window, or `chunkBytes` when no wider window is available.
Each file can read at most `min(chunkBytes, floor(window / pathCount))` bytes. Omitting `maximumBytes`
uses the smaller of this share and the ordinary read default. A `snapshot` pins a single file, so a
request with a snapshot must omit `additionalPaths` or send an empty array.

With `inspectAndRead: true`, omit `snapshot` and start at offset zero. Each value contains
`metadata` from a followed stat. For a regular file that fits entirely within its byte window,
the desktop checks that generation on the opened descriptor before and after reading and includes
the ordinary result under `read`. A path-specific content failure returns `readError` instead.
Larger files and non-files return only metadata. A caller can continue with a separate pinned
request using that metadata. Loss of authority or cancellation stops the whole request.

Omitting `additionalPaths` or sending `[]` keeps the single-path response. A nonempty array requests
a `ConnectorHostPathBatch<Value>` in the existing signed response. The `results` array has one entry
per input, in order. Index zero refers to `path`. Each entry carries either the usual single-path
`value` or a public `ConnectorHostErrorCode`. For example, a listing that succeeds for the first path
and cannot find the second can return this result.

```json
{"results":[{"index":0,"value":{"entries":[],"nextOffset":null}},{"index":1,"errorCode":"not-found"}]}
```

## Host stdio channel

`protocol/ConnectorHostStdio.js` declares the streaming stdio channel to a started host process: the authority's
channel permit, the controller frames (`open`, `input`, `credit`, `renew`, `close`), the device frames (`opened`,
`output`, `accepted`, `lost`, `exit`, `closed`), their routes and `ConnectorHostStdioLimits`.
`protocol/ConnectorHostStdioCodec.js` decodes them strictly and `protocol/ConnectorHostStdioProof.js` holds their
transcripts, signing and verification. The authority signs the permit, the controller signs its frames with the
channel key the permit binds, and the device signs with its enrolled key, so the hops between them carry frames they
can neither forge nor alter. A connector that serves channels reports the `process-stdio-channel` capability.

## Inventory

A connector signs the facts about its computer as it sends them. `ConnectorInventoryCodec.publication` checks them and
keeps the object unchanged, so the signature also covers names this version does not know and a newer connector stays
connected. Every hop passes that object on. `SystemSpecificationCodec.read` then gives only the facts this version
knows.

Every other signed message is closed: an unknown field refuses the message and ends the connection. So a new behaviour
is announced as a name in the inventory's capability list, and its messages go only to a side that announced it. A new
field in any other signed message needs every reader live before the first sender is released.

A server keeps the last inventory it accepted. An older server can still read one that only adds a capability name, but
versions before the one that keeps the sent object refuse a stored inventory with a new top-level field. Once a
connector sends such a field, a server must not go back to one of those versions.

The connector's own version travels as such a name too, for example `connector-0-1-55`; `system/ConnectorVersionName.js`
writes and reads it. It is information for diagnostics. A connector reports it about itself, so nothing may be allowed or
refused because of it.

## Update request

A connector whose installed updater can be asked to look for a release reports the `update-check` capability. The
request names no version and no address: the updater looks in its own signed feed, never installs an older release and
answers at most one request an hour. A connector without the capability must not be sent one.

While a verified update waits for the work running on the computer, the connector also reports `update-waiting`. It is
a state, not a behaviour: a connector without it lacks nothing.

## Develop

```sh
npm ci
npm run check   # typecheck, rebuild dist/, fail if the committed dist/ is out of date, then run the golden tests
```

`test/golden/ConnectorTestCases.json` holds calls captured from the Nerva Connector test suite. Each case pins the
digest of the result that Nerva Connector and the Nerva backend both produced before these modules were shared, so a
change to any shared transcript or decoder output fails `npm test`.

Change the protocol here, run `npm run check`, commit `src/` and `dist/` together, then move both consumers to the
new commit in the same change.
