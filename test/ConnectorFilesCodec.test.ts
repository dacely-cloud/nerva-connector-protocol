// SPDX-FileCopyrightText: 2026 Dacely <business@dacely.com>
// SPDX-License-Identifier: LicenseRef-Proprietary

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ConnectorFileFailure, type ConnectorFileStat } from '../dist/protocol/ConnectorFiles.js';
import { ConnectorFilesCodec } from '../dist/protocol/ConnectorFilesCodec.js';
import { ConnectorFileAction } from '../dist/protocol/ConnectorFileTypes.js';

/** A stat of one root-relative name, the lookup whose failure tells absence from refusal. */
const stat: ConnectorFileStat = {
    action: ConnectorFileAction.Stat,
    requestId: '00000000-0000-4000-8000-000000000000',
    rootId: 'project',
    policySha256: 'a'.repeat(64),
    path: 'generic-created.txt',
};

test('a missing name decodes as not-found, apart from a refusal', (): void => {
    assert.deepEqual(ConnectorFilesCodec.response({ ok: false, error: 'not-found' }, stat), {
        ok: false,
        error: ConnectorFileFailure.NotFound,
    });
    assert.deepEqual(ConnectorFilesCodec.response({ ok: false, error: 'denied' }, stat), {
        ok: false,
        error: ConnectorFileFailure.Denied,
    });
});

test('an unknown failure is still refused rather than widened into absence', (): void => {
    assert.throws(
        (): unknown => ConnectorFilesCodec.response({ ok: false, error: 'missing' }, stat),
        /Unsupported native failure/u,
    );
    assert.throws(
        (): unknown =>
            ConnectorFilesCodec.response({ ok: false, error: 'not-found', result: {} }, stat),
    );
});
