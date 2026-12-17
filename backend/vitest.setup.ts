// Tests that exercise the real auth verifier need a signing key. Individual tests override or
// remove it to check the fail-closed paths.
process.env.JWT_SECRET ??= "test-jwt-secret-masroof-0123456789abcdef0123456789";
