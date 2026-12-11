import 'dotenv/config';
const key = process.env.GROQ_API_KEY;
if (!key) { console.log("No key"); process.exit(1); }
fetch("https://api.groq.com/openai/v1/models", { headers: { "Authorization": `Bearer ${key}` } })
  .then(res => res.json())
  .then(json => console.log(JSON.stringify(json, null, 2)))
  .catch(err => console.error(err));
