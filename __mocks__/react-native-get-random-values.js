// The real module installs `crypto.getRandomValues` from a native module
// (and its source cannot be loaded by Jest). Node already has one.
module.exports = {};
