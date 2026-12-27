// SPDX-FileCopyrightText: 2026 Dacely <business@dacely.com>
// SPDX-License-Identifier: LicenseRef-Proprietary

import assert from 'node:assert/strict';
import { createHash, randomBytes } from 'node:crypto';
import { test } from 'node:test';
import { fileUploadChecks } from './ConnectorFileUpload.ts';
import type { PurposeSigner, PurposeVerifier } from '../dist/identity/PurposeSignature.js';
import {
    ConnectorFileDownloadKind as Kind,
    ConnectorFileDownloadSourceKind as Source,
    type ConnectorFileDownloadControl as Control,
    type ConnectorFileDownloadFailed as Failed,
    type ConnectorFileDownloadIdentity as Identity,
    type ConnectorFileDownloadOpened as Opened,
    type ConnectorFileDownloadPermit as Permit,
    type ConnectorFileDownloadPermitBody as PermitBody,
    type ConnectorFileDownloadReceipt as Receipt,
    type ConnectorFileDownloadRequest as Request,
} from '../dist/protocol/ConnectorFileDownload.js';
import { ConnectorFileDownloadCodec as Codec } from '../dist/protocol/ConnectorFileDownloadCodec.js';
import { ConnectorFileDownloadProof as Proof } from '../dist/protocol/ConnectorFileDownloadProof.js';
import { ConnectorFilesCodec } from '../dist/protocol/ConnectorFilesCodec.js';
import { ConnectorFileLimits, type ConnectorFileRequest } from '../dist/protocol/ConnectorFiles.js';
import { ConnectorFileAction } from '../dist/protocol/ConnectorFileTypes.js';
import { ConnectorHostStdioLimits as Channel } from '../dist/protocol/ConnectorHostStdio.js';

/** Exercise the actual composite device and authority keys shared with the channel tests. */
export function fileDownloadChecks(
    authority: PurposeSigner,
    device: PurposeSigner,
    verifier: PurposeVerifier,
): void {
    const transferId: string = randomBytes(32).toString('base64url');
    const request: Request = {
        environmentId: 'environment',
        bindingSha256: randomBytes(32).toString('hex'),
        source: {
            kind: Source.Root,
            path: 'folder/file',
            policySha256: randomBytes(32).toString('hex'),
            rootId: 'work',
            authorization: '{"kind":"independent"}',
        },
    };
    const body: PermitBody = {
        authorityId: 'authority',
        transferId,
        request,
        accountSha256: randomBytes(32).toString('hex'),
        enrollmentId: 'conn_' + randomBytes(32).toString('hex'),
        slot: 0,
        leaseId: randomBytes(32).toString('base64url'),
        devicePublicKey: device.publicKey,
        jobId: 'original',
        issuedAtMs: 1n,
        expiresAtMs: 1n + Channel.permitMs,
    };
    const identity: Identity = {
        transferId,
        enrollmentId: body.enrollmentId,
        leaseId: body.leaseId,
        requestHash: Proof.requestHash(request),
    };

    test('file upload binds preparation, release and signed publication to one approved write', (): void => {
        fileUploadChecks(authority, device, verifier, body);
    });

    test('file download binds the original request, authority, device, lease and terminal digest', (): void => {
        const permit: Permit = Proof.signPermit(authority, body);
        const received: Permit = Codec.permit(JSON.parse(Codec.encode(permit)));
        Proof.verifyPermit(verifier, authority.publicKey, received, body.issuedAtMs);
        assert.throws(() => Proof.verifyPermit(verifier, device.publicKey, received, 1n));
        assert.throws(() => Proof.verifyPermit(verifier, authority.publicKey, received, body.expiresAtMs));
        const changed: Request = { ...request, source: { ...request.source, path: 'other' } };
        assert.throws(() => Proof.verifyPermit(verifier, authority.publicKey, {
            ...received, request: changed,
        }, 1n));
        const renewal: Permit = Proof.signPermit(authority, {
            ...body, issuedAtMs: 2n, expiresAtMs: body.expiresAtMs + 1n,
            leaseId: randomBytes(32).toString('base64url'),
        });
        Proof.verifyPermit(verifier, authority.publicKey, renewal, 2n);
        Proof.verifyRenewal(received, renewal);
        assert.throws(() => Proof.verifyRenewal(renewal, received));
        assert.throws(() => Proof.verifyRenewal(received, { ...renewal, jobId: 'another' }));
        assert.throws(() => Proof.verifyRenewal(received, { ...renewal, request: changed }));
        const size: bigint = BigInt(Number.MAX_SAFE_INTEGER) + 2n;
        const opened: Opened = Proof.signOpened(device, { ...identity, kind: Kind.Opened, size });
        const sha256: string = randomBytes(32).toString('hex');
        const receipt: Receipt = Proof.signReceipt(device, {
            ...identity, kind: Kind.Receipt, size, sha256,
        });
        const failed: Failed = Proof.signFailed(device, { ...identity, kind: Kind.Failed });
        Proof.verifyOpened(verifier, received, Codec.opened(JSON.parse(Codec.encode(opened))));
        Proof.verifyReceipt(verifier, received, Codec.receipt(JSON.parse(Codec.encode(receipt))));
        Proof.verifyFailed(verifier, received, Codec.failed(JSON.parse(Codec.encode(failed))));
        assert.throws(() => Proof.verifyOpened(verifier, renewal, opened));
        assert.throws(() => Proof.verifyOpened(verifier, received, { ...opened, size: size - 1n }));
        assert.throws(() => Proof.verifyReceipt(verifier, received, { ...receipt, sha256: body.accountSha256 }));
        assert.throws(() => Proof.verifyReceipt(verifier, received, { ...receipt, signature: opened.signature }));
        assert.throws(() => Proof.verifyFailed(verifier, received, { ...failed, signature: receipt.signature }));
        const empty: Receipt = Proof.signReceipt(device, {
            ...identity, kind: Kind.Receipt, size: 0n, sha256: createHash('sha256').digest('hex'),
        });
        Proof.verifyReceipt(verifier, received, empty);
        const controls: readonly Control[] = [
            { kind: Kind.Permit, permit },
            { kind: Kind.Credit, transferId, offset: size },
            opened, receipt, failed,
        ];
        for (const value of controls) {
            assert.deepEqual(Codec.control(JSON.parse(Codec.encode(value))), value);
        }
    });

    test('file download parses only canonical grants, explicit scoped authority and exact fields', (): void => {
        const start: unknown = JSON.parse(Codec.encode({ transferId, request }));
        assert.deepEqual(Codec.start(start), { transferId, request });
        const host: Request = Codec.request({
            ...request,
            source: { kind: Source.Host, grantId: request.bindingSha256, grantRevision: '1', path: '/a' },
        });
        assert.deepEqual(Codec.hostArguments({ path: host.source.path, downloadId: transferId }), {
            path: host.source.path, downloadId: transferId,
        });
        assert.throws(() => Codec.hostArguments({ path: '/a', downloadId: transferId, offset: '0' }));
        assert.throws(() => Codec.request({ ...host, source: { ...host.source, grantRevision: '01' } }));
        assert.throws(() => Codec.request({ ...request, source: { ...request.source, path: '../a' } }));
        assert.throws(() => Codec.request({ ...request, source: { ...request.source, authorization: '' } }));
        assert.throws(() => Codec.request({ ...request, source: {
            ...request.source, authorization: '{ "kind": "independent" }',
        } }));
        assert.throws(() => Codec.start({ transferId, request, url: 'untrusted' }));
        assert.throws(() => Codec.credit({ kind: Kind.Credit, transferId, offset: 1 }));
        assert.throws(() => Codec.credit({ kind: Kind.Credit, transferId, offset: '-1' }));
        let ran: boolean = false;
        assert.throws(() => Codec.control({
            get kind(): string { ran = true; return Kind.Credit; }, transferId, offset: '1',
        }));
        assert.equal(ran, false);
    });

    test('file download read preparations cannot be confused with inline reads or other originals', (): void => {
        const requestId: string = Codec.requestId(transferId);
        const read = {
            requestId,
            action: ConnectorFileAction.Read,
            rootId: 'work',
            policySha256: randomBytes(32).toString('hex'),
            path: 'folder/file',
            offset: '0',
            limit: ConnectorFileLimits.readBytes,
        } as const;
        const ready: ConnectorFileRequest = ConnectorFilesCodec.request({ ...read, downloadId: transferId });
        const plain: ConnectorFileRequest = ConnectorFilesCodec.request(read);
        assert(ready.action === ConnectorFileAction.Read && plain.action === ConnectorFileAction.Read);
        const result = { action: ready.action, requestId, downloadId: transferId } as const;
        assert.deepEqual(ConnectorFilesCodec.response({ ok: true, result }, ready), { ok: true, result });
        assert.throws(() => ConnectorFilesCodec.response({ ok: true, result }, plain));
        assert.throws(() => ConnectorFilesCodec.response({ ok: true, result: {
            ...result, downloadId: randomBytes(32).toString('base64url'),
        } }, ready));
        assert.throws(() => ConnectorFilesCodec.request({ ...read, offset: '1', downloadId: transferId }));
        assert.throws(() => ConnectorFilesCodec.request({ ...read, downloadId: 'malformed' }));
    });
}
