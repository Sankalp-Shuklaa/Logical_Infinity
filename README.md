# Logical Infinity - Local Development Guide

Welcome to **Logical Infinity**, a Socratic AI tutor built with React, Tailwind CSS, Firebase, and the Gemini API. This guide will help you run the application locally on your machine using VS Code.

## Prerequisites

1. **Node.js**: Ensure you have Node.js installed (v18 or higher recommended). You can download it from [nodejs.org](https://nodejs.org/).
2. **VS Code**: Download and install [Visual Studio Code](https://code.visualstudio.com/).
3. **Gemini API Key**: You need an API key from Google AI Studio. Get one at [aistudio.google.com/app/apikey](https://aistudio.google.com/app/apikey).

## Step 1: Open the Project in VS Code

1. Download the project files (via the "Export to ZIP" or "Export to GitHub" option in AI Studio).
2. Extract the ZIP file to a folder on your computer.
3. Open **VS Code**.
4. Go to `File > Open Folder...` and select the extracted folder.

## Step 2: Install Dependencies

1. Open the integrated terminal in VS Code by going to `Terminal > New Terminal` (or pressing `` Ctrl+` ``).
2. Run the following command to install all required dependencies:
   ```bash
   npm install
   ```

## Step 3: Configure Environment Variables

1. In the root of your project, create a new file named `.env`.
2. Open the `.env` file and add your Gemini API key:
   ```env
   GEMINI_API_KEY="your_actual_api_key_here"
   ```
   *(Replace `your_actual_api_key_here` with the API key you got from Google AI Studio).*

## Step 4: Firebase Configuration

The project is already configured to connect to the Firebase backend provisioned by AI Studio (via `firebase-applet-config.json`). 

**Important Note for Localhost:**
Firebase Authentication usually allows `localhost` by default. If you encounter any "Unauthorized Domain" errors when trying to sign in with Google locally, you will need to set up your own Firebase project:
1. Go to the [Firebase Console](https://console.firebase.google.com/).
2. Create a new project.
3. Enable **Authentication** (Google Provider) and **Firestore Database**.
4. Register a Web App and copy the `firebaseConfig` object.
5. Replace the contents of `firebase-applet-config.json` with your new config.
6. **Deploy Security Rules**: If you create a new project, you must deploy the security rules found in `firestore.rules` to your new Firebase project to ensure your database is secure.

## Step 5: Run the Development Server

1. In the VS Code terminal, start the local development server:
   ```bash
   npm run dev
   ```
2. The terminal will display a local URL (usually `http://localhost:3000`).
3. `Ctrl+Click` (or `Cmd+Click` on Mac) the link to open the app in your browser.

## VS Code Integration

This project includes `.vscode` settings to make your development experience smoother:
- **Launch Configurations**: You can press `F5` to launch the app directly in Edge or Chrome with the debugger attached.
- **Formatting**: Prettier is set as the default formatter for TypeScript and React files.

## Features Included
- **Socratic Mode**: Guides you to answers instead of giving them directly.
- **Practice Mode**: Tests your knowledge on specific topics with adaptive difficulty.
- **Peer Mode**: Acts as a study buddy.
- **Math Rendering**: Renders LaTeX equations perfectly.
- **Chat Export**: Download your chat history as `.txt` or `.md`.
- **File Uploads**: Analyze images and documents.
- **Gamification**: Earn Logic Points and track your daily streaks.

## Troubleshooting

- **"Gemini API key is missing"**: Ensure your `.env` file is named exactly `.env` (no extensions) and is in the root folder (same level as `package.json`). Restart the dev server after adding the file.
- **Firebase Auth Errors**: If Google Sign-In fails, check your browser console. If it mentions unauthorized domains, you may need to use your own Firebase project as described in Step 4.
- **Port in Use**: If port 3000 is in use, Vite will automatically try the next available port. Check the terminal output for the correct URL.
