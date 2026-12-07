import * as core from '@actions/core';
import { login } from './login-config';

// Parser and filesystem errors can contain credential material.
login().catch(() => core.setFailed('Could not prepare private Nibbler login config'));
