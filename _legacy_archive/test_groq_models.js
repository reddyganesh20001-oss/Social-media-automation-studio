import 'dotenv/config';
import fetch from 'node-fetch';
const apiKey = process.env.GROQ_API_KEY;
async function run() {
  const res = await fetch("https://api.groq.com/openai/v1/models", {
    headers: { "Authorization": `Bearer ${apiKey}` }
  });
  if (res.ok) {
    const data = await res.json();
    console.log(data.data.map(m => m.id).join(", "));
  } else {
    console.log("Failed to fetch models", res.status, await res.text());
  }
}
run();
