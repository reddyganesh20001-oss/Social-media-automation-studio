import 'dotenv/config';
const apiKey = process.env.GROQ_API_KEY;
async function run() {
  const models = ["llama-3.1-8b-instant", "mixtral-8x7b-32768", "llama3-8b-8192", "llama3-70b-8192"];
  for (const m of models) {
    const res = await fetch("https://api.groq.com/openai/v1/chat/completions", {
      method: "POST", headers: { "Authorization": `Bearer ${apiKey}`, "Content-Type": "application/json" },
      body: JSON.stringify({ model: m, messages: [{ role: "user", content: "test" }] })
    });
    console.log(m, res.status);
    if (!res.ok) console.log(await res.text());
  }
}
run();
