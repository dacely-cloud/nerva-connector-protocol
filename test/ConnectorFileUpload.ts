// SPDX-FileCopyrightText: 2026 Dacely <business@dacely.com>
// SPDX-License-Identifier: LicenseRef-Proprietary

import assert from 'node:assert/strict';
import { createHash, randomBytes } from 'node:crypto';
import type { PurposeSigner, PurposeVerifier } from '../dist/identity/PurposeSignature.js';
import {
    ConnectorFileDownloadFailure as Failure,
    ConnectorFileDownloadKind as Kind,
    ConnectorFileDownloadSourceKind as Source,
    type ConnectorFileDownloadCommit as Commit,
    type ConnectorFileDownloadFailed as Failed,
    type ConnectorFileDownloadIdentity as Identity,
    type ConnectorFileDownloadOpened as Opened,
    type ConnectorFileDownloadPermit as Permit,
    type ConnectorFileDownloadPermitBody as PermitBody,
    type ConnectorFileDownloadReceipt as Receipt,
    type ConnectorFileTransferWrite as Write,
    type ConnectorFileUploadRequest as Upload,
} from '../dist/protocol/ConnectorFileDownload.js';
import { ConnectorFileDownloadCodec as Codec } from '../dist/protocol/ConnectorFileDownloadCodec.js';
import { ConnectorFileDownloadProof as Proof } from '../dist/protocol/ConnectorFileDownloadProof.js';
import { ConnectorFileDownloadWindow as Window } from '../dist/protocol/ConnectorFileDownloadWindow.js';
import type { ConnectorFileReceive, ConnectorFileReceiveResult } from '../dist/protocol/ConnectorFiles.js';
import { ConnectorFilesCodec as Files } from '../dist/protocol/ConnectorFilesCodec.js';
import { ConnectorFileAction as Action } from '../dist/protocol/ConnectorFileTypes.js';
import { ConnectorHostStdioLimits as Channel } from '../dist/protocol/ConnectorHostStdio.js';

/** Exercise both preparation forms, the exact write receipt and the final release proof. */
export function fileUploadChecks(
    authority: PurposeSigner,
    device: PurposeSigner,
    verifier: PurposeVerifier,
    read: PermitBody,
): void {
    const secret: Buffer = randomBytes(32);
    const nonce: string = secret.toString('base64url');
    const transferId: string = Proof.commitHash(nonce);
    assert.equal(transferId, createHash('sha256').update(secret).digest('base64url'));
    const size: bigint = BigInt(Number.MAX_SAFE_INTEGER) + 2n;
    const sha256: string = randomBytes(32).toString('hex');
    const write: Write = { size: size.toString(), sha256 };
    const request: Upload = Codec.uploadRequest({ ...read.request, write });
    assert.deepEqual(Codec.start(JSON.parse(Codec.encode({ transferId, request }))), { transferId, request });
    assert.deepEqual(Codec.readRequest(read.request), read.request);
    assert.throws(() => Codec.readRequest(request));
    assert.throws(() => Codec.uploadRequest(read.request));
    assert.throws(() => Codec.request({ ...request, write: undefined }));
    assert.throws(() => Codec.request({ ...request, nonce }));
    assert.throws(() => Codec.write({ ...write, size: '01' }));
    assert.throws(() => Codec.write({ ...write, size: Number(size) }));
    assert.throws(() => Codec.write({ ...write, sha256: nonce }));
    assert.throws(() => Codec.write({ ...write, dataBase64: '' }));
    const empty: Write = { size: '0', sha256: createHash('sha256').digest('hex') };
    assert.deepEqual(Codec.write(empty), empty);
    const host: Upload = Codec.uploadRequest({
        ...request,
        source: { kind: Source.Host, grantId: request.bindingSha256, grantRevision: '1', path: '/a' },
    });
    const path: string = host.source.path;
    assert.deepEqual(Codec.hostArguments({ path, downloadId: transferId, write }), {
        path, downloadId: transferId, write,
    });
    assert.throws(() => Codec.hostArguments({ path, downloadId: transferId, write, mode: 'replace' }));
    assert(request.source.kind === Source.Root);
    const requestId: string = Codec.requestId(transferId);
    const job: ConnectorFileReceive = {
        action: Action.Receive, requestId, downloadId: transferId, write,
        path: request.source.path, rootId: request.source.rootId, policySha256: request.source.policySha256,
    };
    assert.equal(Files.isMutation(job.action), true);
    assert.deepEqual(Files.request(job), job);
    assert.throws(() => Files.request({ ...job, path: '.' }));
    assert.throws(() => Files.request({ ...job, dataBase64: '' }));
    assert.throws(() => Files.request({ ...job, action: Action.Write }));
    let invoked: boolean = false;
    assert.throws(() => Files.request({
        ...job, get path(): string { invoked = true; return job.path; },
    }));
    assert.equal(invoked, false);
    const result: ConnectorFileReceiveResult = { action: Action.Receive, requestId, downloadId: transferId };
    assert.deepEqual(Files.response({ ok: true, result }, job), { ok: true, result });
    assert.throws(() => Files.response({
        ok: true, get result(): ConnectorFileReceiveResult { invoked = true; return result; },
    }, job));
    assert.equal(invoked, false);
    assert.throws(() => Files.response({ ok: true, result: { ...result, action: Action.Read } }, job));
    assert.throws(() => Files.response({ ok: true, result: { ...result, downloadId: read.transferId } }, job));
    const body: PermitBody = { ...read, transferId, request };
    const permit: Permit = Codec.permit(JSON.parse(Codec.encode(Proof.signPermit(authority, body))));
    Proof.verifyPermit(verifier, authority.publicKey, permit, body.issuedAtMs);
    assert.throws(() => Proof.verifyPermit(verifier, authority.publicKey, {
        ...permit, request: read.request,
    }, body.issuedAtMs));
    const download: Permit = Proof.signPermit(authority, { ...read, transferId });
    assert.throws(() => Proof.verifyRenewal(permit, download));
    assert.throws(() => Proof.verifyRenewal(permit, { ...permit, request: { ...request, write: empty } }));
    const release: Commit = { kind: Kind.Commit, transferId, nonce };
    assert.deepEqual(Codec.control(JSON.parse(Codec.encode(release))), release);
    Proof.verifyCommit(permit, release);
    assert.throws(() => Proof.verifyCommit(download, release));
    assert.throws(() => Proof.verifyCommit(permit, { ...release, transferId: read.transferId }));
    assert.throws(() => Proof.verifyCommit(permit, { ...release, nonce: read.transferId }));
    const identity: Identity = {
        transferId, enrollmentId: permit.enrollmentId,
        leaseId: permit.leaseId, requestHash: Proof.requestHash(request),
    };
    const opened: Opened = Proof.signOpened(device, { ...identity, kind: Kind.Opened, size });
    Proof.verifyOpened(verifier, permit, opened);
    assert.throws(() => Proof.verifyOpened(verifier, permit, Proof.signOpened(device, {
        ...identity, kind: Kind.Opened, size: size - 1n,
    })));
    const receipt: Receipt = Proof.signReceipt(device, { ...identity, kind: Kind.Receipt, size, sha256 });
    Proof.verifyReceipt(verifier, permit, Codec.receipt(JSON.parse(Codec.encode(receipt))));
    assert.throws(() => Proof.verifyReceipt(verifier, permit, Proof.signReceipt(device, {
        ...identity, kind: Kind.Receipt, size, sha256: empty.sha256,
    })));
    const failed: Failed = Proof.signFailed(device, { ...identity, kind: Kind.Failed, reason: Failure.Exists });
    Proof.verifyFailed(verifier, permit, Codec.failed(JSON.parse(Codec.encode(failed))));
    assert.throws(() => Proof.verifyFailed(verifier, permit, {
        ...identity, kind: Kind.Failed, signature: failed.signature,
    }));
    assert.throws(() => Proof.verifyFailed(verifier, download, Proof.signFailed(device, {
        ...identity, kind: Kind.Failed, requestHash: Proof.requestHash(download.request), reason: Failure.Exists,
    })));
    Proof.verifyFailed(verifier, permit, Codec.failed(JSON.parse(Codec.encode(Proof.signFailed(device, {
        ...identity, kind: Kind.Failed, reason: Failure.Present,
    })))));
    assert.throws(() => Proof.verifyFailed(verifier, download, Proof.signFailed(device, {
        ...identity, kind: Kind.Failed, requestHash: Proof.requestHash(download.request), reason: Failure.Present,
    })));
    let now: bigint = 0n;
    const window: Window = new Window((): bigint => now);
    assert.equal(window.demand(0n, 0n), undefined);
    assert.equal(window.demand(0n, size), Channel.outputWindowBytes);
    assert.throws(() => window.received(window.credited + 1n));
    now += 1n;
    const received: bigint = window.credited;
    window.received(received);
    assert.equal(window.demand(0n, size), undefined);
    assert.throws(() => window.received(received));
    assert.throws(() => window.demand(received + 1n, size));
    assert.equal(window.demand(received, size), received * 3n);
}
