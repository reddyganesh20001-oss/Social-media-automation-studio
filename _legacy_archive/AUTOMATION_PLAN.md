# Social Media Automation Plan for Toolverse.ai

## 1. Project Overview: What We Have Built
Currently, Toolverse.ai is an intelligent AI news aggregator. The application:
1.  **Fetches Data**: Pulls the latest AI news from Google Search Grounding and various RSS feeds (TechCrunch, VentureBeat, AI News).
2.  **Curates**: Removes duplicates and ensures diverse coverage of events.
3.  **Analyzes & Ranks**: Uses the Gemini API to analyze the fetched articles, rank the top 10 most impactful ones based on "Growth Potential" and "Reach Speed," and generate summaries.
4.  **Displays**: Presents this curated data on a modern, real-time dashboard.

## 2. The Automation Vision: What We Are Going To Do
We want to transform this dashboard into a **fully automated social media engine** with a "Human-in-the-Loop" approval step. 

**The Automated Workflow:**
1.  **Scheduled Trigger**: A backend scheduler (cron job) automatically wakes up every day at a specific time.
2.  **Data Processing & Content Drafting**: The system fetches the news, ranks it, and uses Gemini to automatically write highly engaging social media posts (e.g., a LinkedIn post with appropriate hashtags, and an X/Twitter thread).
3.  **Human Approval Queue**: Instead of posting instantly, these drafts are saved to a database and sent to a hidden "Approval Dashboard".
4.  **One-Click Publishing**: You (the human) log in, review the drafted posts, make any quick edits, and click **"Approve"**. 
5.  **Multi-Platform Broadcast**: Once approved, the backend instantly pushes the post to all connected platforms (LinkedIn, X, Facebook, etc.) simultaneously via their APIs.

## 3. Prerequisites for Automation
To build this pipeline, we need to gather some credentials and set up new infrastructure. Here is the checklist:

### A. Database (Persistent Storage)
Since the system generates drafts when you are not actively looking at the site, we need a place to save them until you approve them.
*   **Requirement**: A database like **Firebase Firestore** or **Cloud SQL (PostgreSQL)**.
*   **Action**: We need to set this up to store `Pending Posts`, `Approved Posts`, and `Published History`.

### B. Social Media Developer Accounts & API Keys
To post programmatically, you need to register Toolverse as a developer application on the target platforms.

**For LinkedIn:**
*   Create an app on the [LinkedIn Developer Portal](https://developer.linkedin.com/).
*   Request access to the **"Share on LinkedIn"** and **"Sign In with LinkedIn"** products.
*   **Required Credentials**: `Client ID`, `Client Secret`, and an `Access Token` authorized for your personal profile or Company Page.

**For X (formerly Twitter):**
*   Create a project on the [X Developer Portal](https://developer.twitter.com/en/portal/dashboard).
*   Set up User Authentication Settings (OAuth 1.0a or OAuth 2.0) with **Read and Write** permissions.
*   **Required Credentials**: `API Key`, `API Secret Key`, `Access Token`, and `Access Token Secret`.

### C. Backend Scheduler (Cron Job)
We need a way to tell the server to run the news-gathering and drafting script automatically every day.
*   **Requirement**: A scheduling library like `node-cron` integrated into our Express server, or an external trigger like Google Cloud Scheduler that hits a secure endpoint on our app daily.

### D. Frontend Approval Interface
*   **Requirement**: We need to build a new UI route (e.g., `/queue` or `/admin`) that fetches pending posts from the database. It will contain text editors for tweaking the AI's drafts and the final "Approve" button that triggers the broadcast.

## 4. How to Proceed
If you are ready to start building this, our next immediate steps should be:
1.  **Database Setup**: Provision Firebase or Cloud SQL so we can start storing data.
2.  **API Key Gathering**: You will need to log into the LinkedIn and X developer portals to generate the keys mentioned above.
3.  **Build the Approval UI**: We can start designing the dashboard where you will review the AI-generated posts.
