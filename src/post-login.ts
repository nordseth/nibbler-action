import * as core from '@actions/core';
import { cleanup } from './login-config';

cleanup().catch(() => core.setFailed('Could not remove private Nibbler login config'));
