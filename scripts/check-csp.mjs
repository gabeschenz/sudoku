// Checks that the built page carries the Content Security Policy and has
// nothing inline that the policy would block. Run after `npm run build`.
import { readFileSync } from 'node:fs';

const html = readFileSync('dist/index.html', 'utf8');
const problems = [];

if (!/<meta[^>]+http-equiv="Content-Security-Policy"/i.test(html)) problems.push('the Content-Security-Policy meta tag is missing');
if (/<script\b(?![^>]*\bsrc=)[^>]*>/i.test(html)) problems.push('an inline <script> is present');
if (/<style\b/i.test(html)) problems.push('an inline <style> is present');
if (/<[^>]+\sstyle\s*=/i.test(html)) problems.push('a style="..." attribute is present');
if (/<[^>]+\son[a-z]+\s*=/i.test(html)) problems.push('an inline event handler (on...=) is present');

if (problems.length) {
  console.error(`dist/index.html fails the security policy check:\n- ${problems.join('\n- ')}`);
  process.exit(1);
}
console.log('dist/index.html carries the security policy and has nothing inline.');
