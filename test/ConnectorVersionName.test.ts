// SPDX-FileCopyrightText: 2026 Dacely <business@dacely.com>
// SPDX-License-Identifier: LicenseRef-Proprietary

import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
    ConnectorHostCapabilities,
    ConnectorHostCapability,
} from '../dist/system/ConnectorHostCapability.js';
import { ConnectorVersionName } from '../dist/system/ConnectorVersionName.js';

test('a version travels as a capability name that a reader without it drops', (): void => {
    for (const version of ['0.1.55', '10.0.0', '99999.99999.99999']) {
        const sent: readonly string[] = [
            ConnectorHostCapability.ProcessOutputWait,
            ConnectorVersionName.of(version),
        ];
        assert.equal(ConnectorVersionName.read(sent), version);
        assert.deepEqual(ConnectorHostCapabilities.read(sent), [
            ConnectorHostCapability.ProcessOutputWait,
        ]);
    }
});

test('only one well-formed version is read and only such a one can be sent', (): void => {
    for (const names of [
        [],
        ['process-output-wait'],
        ['connector-'],
        ['connector-0-1'],
        ['connector-0-1-2-3'],
        ['connector-00-1-2'],
        ['connector-0-1-100000'],
        ['connector-0-1-beta'],
        ['connector-0-1-2', 'connector-0-1-3'],
    ]) {
        assert.equal(ConnectorVersionName.read(names), null);
    }
    for (const version of ['', '0.1', '0.1.2-beta', '01.1.2', '0.1.100000', ' 0.1.2']) {
        assert.throws((): string => ConnectorVersionName.of(version));
    }
});
