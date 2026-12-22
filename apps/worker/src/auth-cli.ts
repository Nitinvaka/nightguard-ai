import { authenticate, credential } from './publisher-auth.js';
try {
  const {summary}=await authenticate(credential());
  console.log(JSON.stringify(summary,null,2));
} catch(error) {
  console.error(error instanceof Error && /^(GitHub |Repository |Unexpected )/.test(error.message)
    ? error.message : 'Authentication check failed');
  process.exitCode=1;
}
