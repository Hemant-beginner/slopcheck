'use strict';
// A comment that mentions require('not-a-real-package') and import from 'nope' should not
// be read: this file is checked for exactly that.
const express = require('express');
const path = require('node:path');
const helper = require('./helper');
const leftPad = require('left-pad');

module.exports = { express, path, helper, leftPad };
