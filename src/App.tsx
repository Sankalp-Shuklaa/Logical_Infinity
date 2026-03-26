import React, { useState, useEffect, useRef } from 'react';
import { 
  Menu, Plus, Settings, MessageSquare, Mic, ArrowUp, 
  Zap, Globe, Calculator, Users, Target, Download,
  Hexagon, LogOut, LogIn, Paperclip, X, CheckCheck, FileText, Image as ImageIcon, Flame
} from 'lucide-react';
import ReactMarkdown from 'react-markdown';
import remarkMath from 'remark-math';
import rehypeKatex from 'rehype-katex';
import { ParticleCanvas } from './components/ParticleCanvas';
import { TypingAnimation } from './components/TypingAnimation';
import { auth, signInWithGoogle, logout, db } from './firebase';
import { onAuthStateChanged, User } from 'firebase/auth';
import { collection, addDoc, query, orderBy, onSnapshot, serverTimestamp, doc, setDoc, where, updateDoc, getDoc, getDocs } from 'firebase/firestore';
import { GoogleGenAI, ThinkingLevel } from '@google/genai';

// Initialize Gemini
let ai: GoogleGenAI | null = null;
try {
  if (process.env.GEMINI_API_KEY) {
    ai = new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY });
  }
} catch (e) {
  console.error("Failed to initialize Gemini:", e);
}

type Message = {
  id: string;
  role: 'user' | 'model';
  content: string;
  createdAt?: any;
  attachment?: {
    data: string;
    mimeType: string;
    name?: string;
  };
};

type Chat = {
  id: string;
  title: string;
  updatedAt: any;
};

enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId: string | undefined;
    email: string | null | undefined;
    emailVerified: boolean | undefined;
    isAnonymous: boolean | undefined;
    tenantId: string | null | undefined;
    providerInfo: {
      providerId: string;
      displayName: string | null;
      email: string | null;
      photoUrl: string | null;
    }[];
  }
}

function handleFirestoreError(error: unknown, operationType: OperationType, path: string | null) {
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: auth.currentUser?.uid,
      email: auth.currentUser?.email,
      emailVerified: auth.currentUser?.emailVerified,
      isAnonymous: auth.currentUser?.isAnonymous,
      tenantId: auth.currentUser?.tenantId,
      providerInfo: auth.currentUser?.providerData.map(provider => ({
        providerId: provider.providerId,
        displayName: provider.displayName,
        email: provider.email,
        photoUrl: provider.photoURL
      })) || []
    },
    operationType,
    path
  }
  console.error('Firestore Error: ', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

export default function App() {
  const [user, setUser] = useState<User | null>(null);
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [messages, setMessages] = useState<Message[]>([]);
  const [chats, setChats] = useState<Chat[]>([]);
  const [input, setInput] = useState('');
  const [attachment, setAttachment] = useState<{ data: string, mimeType: string, name: string } | null>(null);
  const [isTyping, setIsTyping] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [chatId, setChatId] = useState<string | null>(null);
  const messagesEndRef = useRef<HTMLDivElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);

  // Features state
  const [socraticMode, setSocraticMode] = useState(false);
  const [socraticDepth, setSocraticDepth] = useState<'gentle' | 'standard' | 'deep'>('standard');
  const [isListening, setIsListening] = useState(false);
  const [interimTranscript, setInterimTranscript] = useState('');
  const recognitionRef = useRef<any>(null);
  const [mathRendering, setMathRendering] = useState(true);
  const [language, setLanguage] = useState('English');
  const [practiceMode, setPracticeMode] = useState(false);
  const [practiceTopic, setPracticeTopic] = useState('');
  const [tone, setTone] = useState<'eli5' | 'peer' | 'researcher'>('peer');
  const [logicPoints, setLogicPoints] = useState(0);
  const [currentStreak, setCurrentStreak] = useState(0);
  const [isSolved, setIsSolved] = useState(false);

  useEffect(() => {
    if (typeof window !== 'undefined') {
      const SpeechRecognition = (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;
      if (SpeechRecognition) {
        const recognition = new SpeechRecognition();
        recognition.continuous = true;
        recognition.interimResults = true;
        
        const langMap: Record<string, string> = {
          'English': 'en-US',
          'Spanish': 'es-ES',
          'French': 'fr-FR',
          'German': 'de-DE',
          'Chinese': 'zh-CN',
          'Japanese': 'ja-JP',
          'Korean': 'ko-KR',
          'Hindi': 'hi-IN',
          'Arabic': 'ar-SA',
          'Portuguese': 'pt-BR',
          'Russian': 'ru-RU',
          'Italian': 'it-IT'
        };
        recognition.lang = langMap[language] || 'en-US';

        recognition.onresult = (event: any) => {
          let finalT = '';
          let interimT = '';
          for (let i = event.resultIndex; i < event.results.length; ++i) {
            if (event.results[i].isFinal) {
              finalT += event.results[i][0].transcript;
            } else {
              interimT += event.results[i][0].transcript;
            }
          }
          if (finalT) {
            setInput(prev => prev + finalT + ' ');
          }
          setInterimTranscript(interimT);
        };

        recognition.onerror = (event: any) => {
          console.error("Speech recognition error", event.error);
          setIsListening(false);
        };

        recognition.onend = () => {
          setIsListening(false);
          setInterimTranscript('');
        };

        recognitionRef.current = recognition;
      }
    }
  }, [language]);

  const toggleListening = () => {
    if (isListening) {
      recognitionRef.current?.stop();
      setIsListening(false);
    } else {
      if (recognitionRef.current) {
        try {
          recognitionRef.current.start();
          setIsListening(true);
        } catch (e) {
          console.error(e);
        }
      } else {
        alert("Speech recognition is not supported in this browser.");
      }
    }
  };

  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, async (currentUser) => {
      setUser(currentUser);
      if (currentUser) {
        // Ensure user doc exists
        const userDocRef = doc(db, 'users', currentUser.uid);
        try {
          const userDoc = await getDoc(userDocRef);
          const today = new Date().toISOString().split('T')[0];
          
          if (!userDoc.exists()) {
            const userData: any = {
              uid: currentUser.uid,
              email: currentUser.email || '',
              role: 'user',
              createdAt: serverTimestamp(),
              logicPoints: 0,
              currentStreak: 1,
              lastActiveDate: today
            };
            if (currentUser.displayName) userData.name = currentUser.displayName.substring(0, 99);
            if (currentUser.photoURL) userData.photoUrl = currentUser.photoURL.substring(0, 999);
            
            await setDoc(userDocRef, userData);
            setLogicPoints(0);
            setCurrentStreak(1);
          } else {
            const data = userDoc.data();
            let newStreak = data.currentStreak || 0;
            let lastActive = data.lastActiveDate || '';
            
            if (lastActive !== today) {
              const yesterday = new Date();
              yesterday.setDate(yesterday.getDate() - 1);
              const yesterdayStr = yesterday.toISOString().split('T')[0];
              
              if (lastActive === yesterdayStr) {
                newStreak += 1;
              } else {
                newStreak = 1;
              }
            }
            
            const updateData: any = {};
            if (currentUser.displayName) updateData.name = currentUser.displayName.substring(0, 99);
            if (currentUser.photoURL) updateData.photoUrl = currentUser.photoURL.substring(0, 999);
            if (lastActive !== today) {
              updateData.lastActiveDate = today;
              updateData.currentStreak = newStreak;
            }
            
            if (Object.keys(updateData).length > 0) {
              await updateDoc(userDocRef, updateData);
            }
            
            setLogicPoints(data.logicPoints || 0);
            setCurrentStreak(newStreak);
          }
        } catch (e) {
          handleFirestoreError(e, OperationType.WRITE, 'users');
        }
      }
    });
    return () => unsubscribe();
  }, []);

  useEffect(() => {
    if (!user) {
      setChats([]);
      setChatId(null);
      setMessages([]);
      return;
    }
    const q = query(collection(db, 'chats'), where('uid', '==', user.uid), orderBy('updatedAt', 'desc'));
    const unsubscribe = onSnapshot(q, (snapshot) => {
      const fetchedChats = snapshot.docs.map(doc => ({
        id: doc.id,
        ...doc.data()
      })) as Chat[];
      setChats(fetchedChats);
    }, (error) => {
      handleFirestoreError(error, OperationType.LIST, 'chats');
    });
    return () => unsubscribe();
  }, [user]);

  useEffect(() => {
    if (!user || !chatId) {
      if (!chatId) setMessages([]);
      return;
    }
    const q = query(collection(db, 'messages'), where('chatId', '==', chatId), where('uid', '==', user.uid), orderBy('createdAt', 'asc'));
    const unsubscribe = onSnapshot(q, (snapshot) => {
      const fetchedMessages = snapshot.docs.map(doc => ({
        id: doc.id,
        ...doc.data()
      })) as Message[];
      setMessages(fetchedMessages);
    }, (error) => {
      handleFirestoreError(error, OperationType.LIST, 'messages');
    });
    return () => unsubscribe();
  }, [user, chatId]);

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages, isTyping]);

  const chatSessionRef = useRef<any>(null);

  const handleSolve = async () => {
    if (!user || isSolved) return;
    try {
      setIsSolved(true);
      const userDocRef = doc(db, 'users', user.uid);
      await updateDoc(userDocRef, {
        logicPoints: logicPoints + 10
      });
      setLogicPoints(prev => prev + 10);
      
      // Add a system message to acknowledge the solve
      setMessages(prev => [...prev, {
        id: Date.now().toString(),
        role: 'model',
        content: "🎉 **Congratulations!** You've solved the problem and earned **+10 Logic Points**! Keep up the great work.",
        createdAt: new Date()
      }]);
    } catch (e) {
      setIsSolved(false);
      console.error("Failed to award points:", e);
    }
  };

  const handleNextStep = async () => {
    if (!user) return;
    try {
      const newPoints = Math.max(0, logicPoints - 5);
      const userDocRef = doc(db, 'users', user.uid);
      await updateDoc(userDocRef, {
        logicPoints: newPoints
      });
      setLogicPoints(newPoints);
    } catch (e) {
      console.error("Failed to deduct points:", e);
    }
    handleSend("What is the next step?");
  };

  const handleSend = async (text: string = input, forceNewChat: boolean = false) => {
    if (!text.trim() && !attachment) return;
    
    setIsSolved(false);
    setInput('');
    const currentAttachment = attachment;
    setAttachment(null);
    setIsTyping(true);
    if (textareaRef.current) {
      textareaRef.current.style.height = '52px';
    }

    let currentChatId = forceNewChat ? null : chatId;

    try {
      if (!ai) {
        throw new Error("Gemini API key is missing. Please add GEMINI_API_KEY to your .env file.");
      }

      if (user && !currentChatId) {
        try {
          const chatRef = await addDoc(collection(db, 'chats'), {
            uid: user.uid,
            title: text ? text.substring(0, 50) + (text.length > 50 ? '...' : '') : (currentAttachment?.name ? currentAttachment.name.substring(0, 50) : 'File upload'),
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp()
          });
          currentChatId = chatRef.id;
          setChatId(currentChatId);
        } catch (e) {
          handleFirestoreError(e, OperationType.CREATE, 'chats');
        }
      }

      const userMsgId = Date.now().toString();
      const userMessageData: any = {
        chatId: currentChatId,
        uid: user?.uid || 'anonymous',
        role: 'user',
        content: text,
        createdAt: serverTimestamp()
      };
      
      if (currentAttachment) {
        userMessageData.attachment = currentAttachment;
      }

      if (user && currentChatId) {
        try {
          await setDoc(doc(db, 'messages', userMsgId), userMessageData);
          await updateDoc(doc(db, 'chats', currentChatId), {
            updatedAt: serverTimestamp()
          });
        } catch (e) {
          handleFirestoreError(e, OperationType.CREATE, 'messages');
        }
      } else {
        setMessages(prev => [...prev, { id: userMsgId, role: 'user', content: text, attachment: currentAttachment, createdAt: new Date() }]);
      }

      let systemInstruction = `You are Logical Infinity, an AI tutor. You must communicate with the user in ${language}.`;
      if (practiceMode && practiceTopic) {
        systemInstruction += ` You are in Practice Mode. The user wants to practice the topic: '${practiceTopic}'. Your task is to give the user questions related to this topic, starting from easy to difficult. Wait for the user to answer. The user can answer by typing or uploading an image. Read their answer and give suggestions to improve, or show the correct answer if their answer is false. Track the user's progress and increase the difficulty level if the user gives the correct answer. You can give any type of question like MCQ, True/False, Fill in the blanks, short or long answer type questions. Ask one question at a time and wait for the user's response.`;
      } else {
        if (socraticMode) {
          systemInstruction += " Use the Socratic method: ask guiding questions instead of giving direct answers.";
          if (socraticDepth === 'gentle') systemInstruction += " Be very gentle, provide strong hints, and ask one simple question at a time to build confidence.";
          if (socraticDepth === 'deep') systemInstruction += " Be rigorous. Ask probing questions that deeply test fundamental understanding. Do not give away the answer easily.";
        }
        
        if (tone === 'eli5') {
          systemInstruction += " Explain concepts simply using everyday analogies, as if explaining to a 5-year-old. Keep language simple and avoid jargon.";
        } else if (tone === 'peer') {
          systemInstruction += " Act as a relatable study peer. Be collaborative, casual, and explore the topic together rather than acting like a teacher.";
        } else if (tone === 'researcher') {
          systemInstruction += " Act as a technical researcher. Provide deep, rigorous, and highly technical explanations using precise terminology.";
        }
      }
      if (mathRendering) systemInstruction += " Use LaTeX for math equations. Format inline math with single $ and block math with double $$.";

      let history: any[] = [];
      const currentMessages = forceNewChat ? [] : messages;
      if (currentMessages.length > 0) {
         // Only send the last 10 messages to avoid token limits
         const recentMessages = currentMessages.slice(-10);
         history = recentMessages.map(m => {
           const parts: any[] = [];
           if (m.content) parts.push({ text: m.content });
           if (m.attachment) {
             parts.push({
               inlineData: {
                 data: m.attachment.data.split(',')[1],
                 mimeType: m.attachment.mimeType
               }
             });
           }
           return { role: m.role, parts };
         });
      }
      
      chatSessionRef.current = ai.chats.create({
        model: 'gemini-3.1-pro-preview',
        history: history,
        config: {
          systemInstruction,
          thinkingConfig: { thinkingLevel: ThinkingLevel.HIGH }
        }
      });

      let messageParts: any[] = [];
      if (text) messageParts.push({ text });
      if (currentAttachment) {
        messageParts.push({
          inlineData: {
            data: currentAttachment.data.split(',')[1],
            mimeType: currentAttachment.mimeType
          }
        });
      }

      const response = await chatSessionRef.current.sendMessage({ message: messageParts });
      const modelContent = response.text || "I'm sorry, I couldn't generate a response.";

      const modelMsgId = (Date.now() + 1).toString();
      if (user && currentChatId) {
        try {
          await setDoc(doc(db, 'messages', modelMsgId), {
            chatId: currentChatId,
            uid: user.uid,
            role: 'model',
            content: modelContent,
            createdAt: serverTimestamp()
          });
          await updateDoc(doc(db, 'chats', currentChatId), {
            updatedAt: serverTimestamp()
          });
        } catch (e) {
          handleFirestoreError(e, OperationType.CREATE, 'messages');
        }
      } else {
        setMessages(prev => [...prev, { id: modelMsgId, role: 'model', content: modelContent, createdAt: new Date() }]);
      }
      
    } catch (error: any) {
      console.error("Error generating response:", error);
      let errorMessage = "An error occurred while connecting to the AI.";
      
      let errorStr = error?.message || String(error);
      try {
        const parsed = JSON.parse(errorStr);
        if (parsed.error?.message) {
          errorStr = parsed.error.message;
        }
      } catch (e) {
        // Not JSON, ignore
      }

      if (error?.status === 429 || errorStr.includes('429') || errorStr.includes('RESOURCE_EXHAUSTED') || errorStr.includes('quota')) {
        errorMessage = "You've reached the AI's rate limit or quota. Please wait a moment and try again.";
      } else if (errorStr) {
        errorMessage = `Error: ${errorStr}`;
      }

      const errorMsgId = Date.now().toString();
      if (user && currentChatId) {
        try {
          await setDoc(doc(db, 'messages', errorMsgId), {
            chatId: currentChatId,
            uid: user.uid,
            role: 'model',
            content: errorMessage,
            createdAt: serverTimestamp()
          });
        } catch (e) {
          console.error("Failed to save error message:", e);
        }
      } else {
        setMessages(prev => [...prev, { id: errorMsgId, role: 'model', content: errorMessage, createdAt: new Date() }]);
      }
    } finally {
      setIsTyping(false);
    }
  };

  const startNewChat = () => {
    setMessages([]);
    setChatId(null);
    setAttachment(null);
    chatSessionRef.current = null;
    setIsSolved(false);
    if (window.innerWidth < 768) setSidebarOpen(false);
  };

  const handleSuggestionClick = (text: string) => {
    handleSend(text);
  };

  const handleExport = async (e: React.MouseEvent, chatToExport: any, format: 'txt' | 'md') => {
    e.stopPropagation();
    
    let chatMessages = [];
    if (chatToExport.id === chatId) {
      chatMessages = messages;
    } else {
      try {
        const q = query(collection(db, 'messages'), where('chatId', '==', chatToExport.id), orderBy('createdAt', 'asc'));
        const snapshot = await getDocs(q);
        chatMessages = snapshot.docs.map(doc => ({ id: doc.id, ...doc.data() })) as Message[];
      } catch (error) {
        handleFirestoreError(error, OperationType.GET, 'messages');
        return;
      }
    }

    if (chatMessages.length === 0) return;

    let content = '';
    if (format === 'md') {
      content = `# Chat Export: ${chatToExport.title}\n\n`;
      chatMessages.forEach(msg => {
        const role = msg.role === 'user' ? 'User' : 'Logical Infinity';
        const time = msg.createdAt ? new Date(msg.createdAt.toDate ? msg.createdAt.toDate() : msg.createdAt).toLocaleString() : 'Unknown Time';
        content += `**${role}** (${time}):\n${msg.content}\n\n`;
      });
    } else {
      content = `Chat Export: ${chatToExport.title}\n\n`;
      chatMessages.forEach(msg => {
        const role = msg.role === 'user' ? 'User' : 'Logical Infinity';
        const time = msg.createdAt ? new Date(msg.createdAt.toDate ? msg.createdAt.toDate() : msg.createdAt).toLocaleString() : 'Unknown Time';
        content += `[${time}] ${role}:\n${msg.content}\n\n`;
      });
    }

    const blob = new Blob([content], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${chatToExport.title.replace(/[^a-z0-9]/gi, '_').toLowerCase()}_export.${format}`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  };

  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    // Limit file size to 700KB to stay well under Firestore's 1MB document limit
    if (file.size > 700 * 1024) {
      setErrorMsg("File is too large. Please upload a file smaller than 700KB.");
      setTimeout(() => setErrorMsg(null), 5000);
      if (fileInputRef.current) fileInputRef.current.value = '';
      return;
    }

    const reader = new FileReader();
    reader.onloadend = () => {
      setAttachment({
        data: reader.result as string,
        mimeType: file.type,
        name: file.name
      });
    };
    reader.readAsDataURL(file);
    if (fileInputRef.current) {
      fileInputRef.current.value = '';
    }
  };

  const formatTime = (timestamp: any) => {
    if (!timestamp) return '';
    const date = timestamp.toDate ? timestamp.toDate() : new Date(timestamp);
    return date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  };

  return (
    <div className="flex h-screen bg-[#212121] text-gray-100 font-sans overflow-hidden">
      
      {/* Mobile Sidebar Overlay */}
      {sidebarOpen && (
        <div 
          className="fixed inset-0 bg-black/50 z-40 md:hidden"
          onClick={() => setSidebarOpen(false)}
        />
      )}

      {/* Sidebar */}
      <div className={`
        fixed md:static inset-y-0 left-0 z-50
        w-[260px] bg-[#171717] flex flex-col transition-transform duration-300 ease-in-out
        ${sidebarOpen ? 'translate-x-0' : '-translate-x-full md:translate-x-0'}
      `}>
        <div className="p-3">
          <button 
            onClick={startNewChat}
            className="flex items-center gap-2 w-full p-3 rounded-lg hover:bg-[#2f2f2f] transition-colors text-sm font-medium"
          >
            <Hexagon className="w-5 h-5 text-[#7c6ff7]" />
            <span>Logical Infinity</span>
            <Plus className="w-4 h-4 ml-auto" />
          </button>
        </div>

        {/* Dashboard Widget */}
        {user && (
          <div className="px-4 py-3 mx-3 mb-2 bg-gradient-to-br from-[#2f2f2f] to-[#212121] rounded-xl border border-white/5 shadow-inner">
            <div className="flex items-center justify-between mb-2">
              <span className="text-xs font-semibold text-gray-400 uppercase tracking-wider">Dashboard</span>
              <div className="flex items-center gap-1 text-orange-400 bg-orange-400/10 px-2 py-0.5 rounded-full" title="Weekly Streak">
                <Flame size={12} />
                <span className="text-xs font-bold">{currentStreak}</span>
              </div>
            </div>
            <div className="flex items-center gap-2">
              <div className="w-8 h-8 rounded-lg bg-[#7c6ff7]/20 flex items-center justify-center text-[#7c6ff7]">
                <Zap size={16} />
              </div>
              <div>
                <div className="text-lg font-bold text-white leading-none">{logicPoints}</div>
                <div className="text-[10px] text-gray-400 mt-0.5">Logic Points</div>
              </div>
            </div>
          </div>
        )}

        <div className="flex-1 overflow-y-auto scrollbar-thin scrollbar-thumb-[#424242] scrollbar-track-transparent">
          <div className="px-3 py-2">
            <div className="text-xs font-semibold text-gray-500 mb-2 px-2">Features</div>
            <div className="space-y-1">
              <ToggleItem icon={<Zap size={16} />} label="Socratic Mode" active={socraticMode} onClick={() => setSocraticMode(!socraticMode)} />
              {socraticMode && (
                <div className="pl-11 pr-4 py-1 flex flex-col gap-2 mb-2">
                  <div className="text-[10px] font-semibold text-gray-500 uppercase tracking-wider">Questioning Depth</div>
                  <div className="flex bg-[#212121] rounded-lg p-1 border border-white/5">
                    {['gentle', 'standard', 'deep'].map(depth => (
                      <button
                        key={depth}
                        onClick={() => setSocraticDepth(depth as any)}
                        className={`flex-1 text-[11px] capitalize py-1.5 rounded-md transition-all ${socraticDepth === depth ? 'bg-[#7c6ff7] text-white shadow-sm' : 'text-gray-400 hover:text-gray-200'}`}
                      >
                        {depth}
                      </button>
                    ))}
                  </div>
                </div>
              )}
              <ToggleItem icon={<Target size={16} />} label="Practice Mode" active={practiceMode} onClick={() => setPracticeMode(!practiceMode)} />
              {practiceMode && (
                <div className="pl-11 pr-4 py-1 flex flex-col gap-2 mb-2">
                  <div className="flex bg-[#212121] rounded-lg p-1 border border-white/5">
                    <input
                      type="text"
                      placeholder="Enter topic..."
                      value={practiceTopic}
                      onChange={(e) => setPracticeTopic(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' && practiceTopic.trim()) {
                          setMessages([]);
                          setChatId(null);
                          setAttachment(null);
                          chatSessionRef.current = null;
                          if (window.innerWidth < 768) setSidebarOpen(false);
                          setTimeout(() => {
                            handleSend(`Start practice mode on topic: ${practiceTopic}`, true);
                          }, 0);
                        }
                      }}
                      className="flex-1 bg-transparent text-xs text-gray-200 px-2 py-1.5 outline-none"
                    />
                    <button
                      onClick={() => {
                        if (practiceTopic.trim()) {
                          setMessages([]);
                          setChatId(null);
                          setAttachment(null);
                          chatSessionRef.current = null;
                          if (window.innerWidth < 768) setSidebarOpen(false);
                          setTimeout(() => {
                            handleSend(`Start practice mode on topic: ${practiceTopic}`, true);
                          }, 0);
                        }
                      }}
                      className="px-2 text-[#7c6ff7] hover:text-white transition-colors"
                    >
                      <Plus size={14} />
                    </button>
                  </div>
                </div>
              )}
              <div className="flex items-center gap-3 px-2 py-2 text-sm text-gray-300 hover:bg-[#2f2f2f] rounded-lg transition-colors">
                <Globe size={16} />
                <span className="flex-1">Language</span>
                <select 
                  value={language} 
                  onChange={(e) => setLanguage(e.target.value)}
                  className="text-xs bg-[#2f2f2f] px-1.5 py-1 rounded text-gray-400 outline-none border border-white/10 focus:border-[#7c6ff7] cursor-pointer"
                >
                  <option value="English">English</option>
                  <option value="Spanish">Español</option>
                  <option value="French">Français</option>
                  <option value="German">Deutsch</option>
                  <option value="Chinese">中文</option>
                  <option value="Japanese">日本語</option>
                  <option value="Korean">한국어</option>
                  <option value="Hindi">हिन्दी</option>
                  <option value="Arabic">العربية</option>
                  <option value="Portuguese">Português</option>
                  <option value="Russian">Русский</option>
                  <option value="Italian">Italiano</option>
                </select>
              </div>
              <ToggleItem icon={<Calculator size={16} />} label="Math Rendering" active={mathRendering} onClick={() => setMathRendering(!mathRendering)} />
            </div>
          </div>

          <div className="px-3 py-4">
            <div className="text-xs font-semibold text-gray-500 mb-2 px-2">History</div>
            <div className="space-y-1">
              {chats.length > 0 ? chats.map((chat) => (
                <div 
                  key={chat.id} 
                  onClick={() => {
                    setChatId(chat.id);
                    chatSessionRef.current = null;
                    setIsSolved(false);
                    if (window.innerWidth < 768) setSidebarOpen(false);
                  }}
                  className={`flex items-center gap-3 px-2 py-2 text-sm text-gray-300 hover:bg-[#2f2f2f] rounded-lg cursor-pointer transition-colors group ${chatId === chat.id ? 'bg-[#2f2f2f]' : ''}`}
                >
                  <MessageSquare size={16} className="shrink-0" />
                  <span className="truncate flex-1">{chat.title}</span>
                  
                  <div className="relative group/export">
                    <button 
                      className="p-1 text-gray-400 hover:text-white rounded transition-colors opacity-0 group-hover:opacity-100"
                      onClick={(e) => e.stopPropagation()}
                    >
                      <Download size={14} />
                    </button>
                    <div className="absolute right-0 top-full mt-1 w-24 bg-[#2f2f2f] rounded-lg shadow-xl border border-white/10 overflow-hidden hidden group-hover/export:block z-50">
                      <button 
                        onClick={(e) => handleExport(e, chat, 'txt')}
                        className="w-full text-left px-3 py-2 text-xs text-gray-300 hover:bg-white/5 transition-colors"
                      >
                        Export .txt
                      </button>
                      <button 
                        onClick={(e) => handleExport(e, chat, 'md')}
                        className="w-full text-left px-3 py-2 text-xs text-gray-300 hover:bg-white/5 transition-colors"
                      >
                        Export .md
                      </button>
                    </div>
                  </div>
                </div>
              )) : (
                <div className="px-2 py-2 text-sm text-gray-500">No recent chats</div>
              )}
            </div>
          </div>
        </div>

        <div className="p-3 border-t border-white/10">
          {user ? (
            <div className="flex items-center gap-3 px-2 py-2 text-sm text-gray-300 hover:bg-[#2f2f2f] rounded-lg cursor-pointer transition-colors group relative">
              <img src={user.photoURL || `https://ui-avatars.com/api/?name=${user.email}&background=7c6ff7&color=fff`} alt="Avatar" className="w-8 h-8 rounded-full" />
              <span className="flex-1 truncate">{user.displayName || user.email}</span>
              <Settings size={16} className="text-gray-500" />
              
              {/* Logout Popover on hover */}
              <div className="absolute bottom-full left-0 w-full pb-2 hidden group-hover:block">
                <div className="bg-[#2f2f2f] rounded-lg shadow-xl border border-white/10 overflow-hidden">
                  <button onClick={logout} className="w-full flex items-center gap-2 px-4 py-3 text-sm text-red-400 hover:bg-white/5 transition-colors">
                    <LogOut size={16} /> Sign out
                  </button>
                </div>
              </div>
            </div>
          ) : (
            <button onClick={signInWithGoogle} className="flex items-center gap-3 w-full px-2 py-2 text-sm text-gray-300 hover:bg-[#2f2f2f] rounded-lg cursor-pointer transition-colors">
              <div className="w-8 h-8 rounded-full bg-[#2f2f2f] flex items-center justify-center">
                <LogIn size={16} />
              </div>
              <span className="flex-1">Sign in</span>
            </button>
          )}
        </div>
      </div>

      {/* Main Area */}
      <div className="flex-1 flex flex-col relative h-full w-full">
        {/* Error Toast */}
        {errorMsg && (
          <div className="absolute top-16 left-1/2 -translate-x-1/2 z-50 bg-red-500/90 text-white px-4 py-2 rounded-lg shadow-lg text-sm flex items-center gap-2">
            <span>{errorMsg}</span>
            <button onClick={() => setErrorMsg(null)} className="p-1 hover:bg-white/20 rounded-full">
              <X size={14} />
            </button>
          </div>
        )}

        {/* Top Bar */}
        <div className="absolute top-0 left-0 right-0 h-14 flex items-center justify-between px-4 z-10 bg-gradient-to-b from-[#212121] to-transparent">
          <div className="flex items-center gap-3">
            <button 
              onClick={() => setSidebarOpen(true)}
              className="md:hidden p-2 -ml-2 text-gray-400 hover:text-white rounded-md"
            >
              <Menu size={20} />
            </button>
            <span className="font-medium text-lg md:hidden">Logical Infinity</span>
          </div>
          
          <div className="hidden md:flex items-center gap-2 bg-[#2f2f2f]/80 backdrop-blur-sm px-3 py-1.5 rounded-full border border-white/10">
            <span className="text-xs font-medium text-gray-400 mr-1">Tone:</span>
            <div className="flex gap-1">
              {(['eli5', 'peer', 'researcher'] as const).map(t => (
                <button
                  key={t}
                  onClick={() => setTone(t)}
                  className={`px-3 py-1 text-xs font-medium rounded-full capitalize transition-colors ${
                    tone === t 
                      ? 'bg-[#7c6ff7] text-white shadow-sm' 
                      : 'text-gray-400 hover:text-gray-200 hover:bg-white/5'
                  }`}
                >
                  {t === 'eli5' ? 'ELI5' : t}
                </button>
              ))}
            </div>
          </div>

          <div className="flex items-center gap-2">
            {user && (
              <div className="w-8 h-8 rounded-full bg-[#7c6ff7] flex items-center justify-center text-sm font-medium text-white shadow-sm">
                {user.displayName?.charAt(0) || user.email?.charAt(0) || 'U'}
              </div>
            )}
          </div>
        </div>

        {/* Content Area */}
        <div className="flex-1 overflow-y-auto scrollbar-thin scrollbar-thumb-[#424242] scrollbar-track-transparent">
          <div className={`transition-opacity duration-500 ${messages.length === 0 ? 'opacity-100 h-full' : 'opacity-0 h-0 overflow-hidden'}`}>
            <div className="h-full flex flex-col items-center justify-center px-4 relative">
              <ParticleCanvas />
              <div className="z-10 flex flex-col items-center max-w-2xl w-full text-center mt-10">
                <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-[#7c6ff7]/10 text-[#7c6ff7] text-sm font-medium mb-6 border border-[#7c6ff7]/20">
                  <Hexagon size={14} />
                  Logical Infinity
                </div>
                
                <TypingAnimation />
                
                <p className="text-gray-400 mb-12 max-w-md mx-auto text-[15px] leading-relaxed">
                  Your AI tutor with step-by-step explanations, math rendering, 6 languages, voice input, and more.
                </p>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 w-full max-w-xl">
                  {[
                    "Explain Newton's 2nd Law",
                    "Solve x² + 5x + 6 = 0",
                    "What is photosynthesis?",
                    "Explain recursion in programming"
                  ].map((suggestion, i) => (
                    <button
                      key={i}
                      onClick={() => handleSuggestionClick(suggestion)}
                      className="p-4 rounded-xl border border-white/10 bg-[#212121]/80 backdrop-blur-sm hover:bg-[#2f2f2f] text-left text-sm text-gray-300 transition-all hover:border-white/20"
                    >
                      {suggestion}
                    </button>
                  ))}
                </div>
              </div>
            </div>
          </div>

          <div className={`transition-opacity duration-500 ${messages.length > 0 ? 'opacity-100' : 'opacity-0 hidden'}`}>
            <div className="max-w-3xl mx-auto w-full pt-16 pb-32 px-4 md:px-0">
              {messages.map((msg) => (
                <div key={msg.id} className={`py-6 flex gap-4 ${msg.role === 'user' ? 'justify-end' : 'justify-start'}`}>
                  {msg.role === 'model' && (
                    <div className="w-8 h-8 rounded-full bg-[#7c6ff7] flex items-center justify-center shrink-0 mt-1 shadow-sm">
                      <Hexagon size={16} className="text-white" />
                    </div>
                  )}
                  <div className={`
                    max-w-[85%] flex flex-col gap-1
                    ${msg.role === 'user' ? 'items-end' : 'items-start'}
                  `}>
                    <div className={`
                      text-[15px] leading-relaxed shadow-sm
                      ${msg.role === 'user' ? 'bg-[#2f2f2f] px-5 py-3.5 rounded-2xl rounded-tr-sm' : 'text-gray-200'}
                    `}>
                      {msg.role === 'user' ? (
                        <div className="flex flex-col gap-3">
                          {msg.attachment && (
                            msg.attachment.mimeType.startsWith('image/') ? (
                              <div className="relative rounded-xl overflow-hidden border border-white/10 bg-black/20">
                                <img 
                                  src={msg.attachment.data} 
                                  alt="Uploaded" 
                                  className="max-w-full max-h-64 object-contain"
                                />
                              </div>
                            ) : (
                              <div className="flex items-center gap-3 p-3 bg-black/20 rounded-xl border border-white/10 max-w-sm">
                                <div className="p-2 bg-[#7c6ff7]/20 text-[#7c6ff7] rounded-lg">
                                  <FileText size={20} />
                                </div>
                                <div className="flex flex-col min-w-0">
                                  <span className="text-sm font-medium text-gray-200 truncate">
                                    {msg.attachment.name || 'Document'}
                                  </span>
                                  <span className="text-xs text-gray-400 uppercase">
                                    {msg.attachment.mimeType.split('/')[1] || 'FILE'}
                                  </span>
                                </div>
                              </div>
                            )
                          )}
                          {msg.content && <span className="whitespace-pre-wrap">{msg.content}</span>}
                        </div>
                      ) : (
                        <div className="prose prose-invert max-w-none prose-p:leading-relaxed prose-pre:bg-[#0d0d0d] prose-pre:border prose-pre:border-white/10">
                          <ReactMarkdown 
                            remarkPlugins={[remarkMath]}
                            rehypePlugins={[rehypeKatex]}
                          >
                            {msg.content}
                          </ReactMarkdown>
                        </div>
                      )}
                    </div>
                    
                    {/* Timestamp & Read Receipt */}
                    <div className={`flex items-center gap-1.5 text-xs text-gray-500 mt-1 px-1 ${msg.role === 'user' ? 'flex-row-reverse' : 'flex-row'}`}>
                      <span>{formatTime(msg.createdAt)}</span>
                      {msg.role === 'user' && (
                        <CheckCheck size={14} className="text-[#7c6ff7]" />
                      )}
                    </div>
                  </div>
                </div>
              ))}
              {isTyping && (
                <div className="py-6 flex gap-4 justify-start">
                  <div className="w-8 h-8 rounded-full bg-[#7c6ff7] flex items-center justify-center shrink-0 mt-1 shadow-sm">
                    <Hexagon size={16} className="text-white animate-pulse" />
                  </div>
                  <div className="flex flex-col items-start gap-1">
                    <div className="bg-[#2f2f2f]/50 px-4 py-3.5 rounded-2xl rounded-tl-sm flex items-center gap-1.5 h-[46px]">
                      <span className="w-1.5 h-1.5 bg-gray-400 rounded-full animate-bounce" style={{ animationDelay: '0ms' }} />
                      <span className="w-1.5 h-1.5 bg-gray-400 rounded-full animate-bounce" style={{ animationDelay: '150ms' }} />
                      <span className="w-1.5 h-1.5 bg-gray-400 rounded-full animate-bounce" style={{ animationDelay: '300ms' }} />
                    </div>
                    <span className="text-xs text-gray-500 px-1 mt-1">Logical Infinity is thinking...</span>
                  </div>
                </div>
              )}
              {socraticMode && messages.length > 0 && messages[messages.length - 1].role === 'model' && !isTyping && (
                <div className="py-2 flex justify-start gap-2 ml-[48px]">
                  <button
                    onClick={handleNextStep}
                    className="flex items-center gap-2 px-4 py-2 bg-[#7c6ff7]/10 text-[#7c6ff7] border border-[#7c6ff7]/20 rounded-full text-sm font-medium hover:bg-[#7c6ff7]/20 transition-colors"
                  >
                    <span>Guide me to the next step (-5 pts)</span>
                    <ArrowUp size={14} className="rotate-45" />
                  </button>
                  {!isSolved && (
                    <button
                      onClick={handleSolve}
                      className="flex items-center gap-2 px-4 py-2 bg-gradient-to-r from-orange-500 to-orange-600 hover:from-orange-400 hover:to-orange-500 text-white border border-orange-500/20 rounded-full text-sm font-medium transition-colors shadow-sm"
                    >
                      <CheckCheck size={14} />
                      <span>Mark as Solved (+10 pts)</span>
                    </button>
                  )}
                </div>
              )}
              <div ref={messagesEndRef} />
            </div>
          </div>
        </div>

        {/* Input Area */}
        <div className="absolute bottom-0 left-0 right-0 bg-gradient-to-t from-[#212121] via-[#212121] to-transparent pt-6 pb-6 px-4 md:px-8">
          <div className="max-w-3xl mx-auto relative flex flex-col items-center">
            <div className="w-full relative">
              {attachment && (
                <div className="absolute bottom-full left-0 mb-3 p-2 bg-[#2f2f2f] rounded-xl border border-white/10 flex items-center gap-3 max-w-sm shadow-xl">
                {attachment.mimeType.startsWith('image/') ? (
                  <div className="relative w-14 h-14 rounded-lg overflow-hidden bg-black/20 border border-white/5">
                    <img src={attachment.data} alt="Attachment preview" className="w-full h-full object-cover" />
                  </div>
                ) : (
                  <div className="w-14 h-14 bg-[#7c6ff7]/10 rounded-lg flex items-center justify-center flex-col gap-1 border border-[#7c6ff7]/20 text-[#7c6ff7]">
                    <FileText size={20} />
                    <span className="text-[9px] font-bold truncate w-full px-1 text-center">{attachment.name.split('.').pop()?.toUpperCase()}</span>
                  </div>
                )}
                <div className="flex-1 min-w-0 pr-6">
                  <p className="text-sm font-medium text-gray-200 truncate">{attachment.name}</p>
                  <p className="text-xs text-gray-400 uppercase">{attachment.mimeType.split('/')[1] || 'FILE'}</p>
                </div>
                <button 
                  onClick={() => setAttachment(null)}
                  className="p-1.5 bg-black/40 hover:bg-black/80 rounded-full text-white absolute top-2 right-2 transition-colors"
                >
                  <X size={14} />
                </button>
              </div>
            )}
            <div className="relative flex items-end w-full bg-[#2f2f2f] rounded-[16px] border border-white/10 focus-within:border-white/20 transition-colors shadow-lg">
              <input 
                type="file" 
                ref={fileInputRef} 
                onChange={handleFileChange} 
                accept="image/*,application/pdf,text/plain" 
                className="hidden" 
              />
              <button 
                className="p-3 ml-1 text-gray-400 hover:text-white transition-colors"
                onClick={() => fileInputRef.current?.click()}
              >
                <Paperclip size={20} />
              </button>
              <button 
                className={`p-3 text-gray-400 hover:text-white transition-colors relative ${isListening ? 'text-red-400' : ''}`}
                onClick={toggleListening}
              >
                <Mic size={20} />
                {isListening && (
                  <span className="absolute top-2.5 right-2.5 w-2 h-2 bg-red-500 rounded-full animate-pulse" />
                )}
              </button>
              
              <div className="flex-1 flex flex-col justify-center min-h-[52px] py-1">
                <textarea
                  ref={textareaRef}
                  value={input}
                  onChange={(e) => {
                    setInput(e.target.value);
                    if (textareaRef.current) {
                      textareaRef.current.style.height = 'auto';
                      textareaRef.current.style.height = `${Math.min(textareaRef.current.scrollHeight, 200)}px`;
                    }
                  }}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' && !e.shiftKey) {
                      e.preventDefault();
                      handleSend();
                    }
                  }}
                  placeholder="Ask anything..."
                  className="w-full max-h-[200px] bg-transparent border-none focus:outline-none focus:ring-0 resize-none text-gray-100 text-[15px] placeholder-gray-500 py-2.5 px-2"
                  rows={1}
                  style={{ height: '44px' }}
                />
                {isListening && (
                  <div className="text-xs text-[#7c6ff7] animate-pulse px-2 pb-1">
                    {interimTranscript || "Listening..."}
                  </div>
                )}
              </div>
              
              <button 
                onClick={() => handleSend()}
                disabled={(!input.trim() && !attachment) || isTyping}
                className="p-2 m-2 bg-white text-black rounded-lg hover:bg-[#7c6ff7] hover:text-white disabled:opacity-50 disabled:hover:bg-white disabled:hover:text-black transition-colors"
              >
                <ArrowUp size={18} className="stroke-[3]" />
              </button>
            </div>
            </div>
            <div className="text-center mt-2 text-xs text-gray-500">
              Logical Infinity · Powered by Gemini Pro
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

// Helper component for sidebar toggles
function ToggleItem({ icon, label, active, onClick }: { icon: React.ReactNode, label: string, active: boolean, onClick: () => void }) {
  return (
    <div 
      onClick={onClick}
      className="flex items-center gap-3 px-2 py-2 text-sm text-gray-300 hover:bg-[#2f2f2f] rounded-lg cursor-pointer transition-colors"
    >
      <div className={active ? "text-[#7c6ff7]" : ""}>{icon}</div>
      <span className="flex-1">{label}</span>
      <div className={`w-8 h-4 rounded-full relative transition-colors ${active ? 'bg-[#7c6ff7]' : 'bg-gray-600'}`}>
        <div className={`absolute top-0.5 left-0.5 w-3 h-3 rounded-full bg-white transition-transform ${active ? 'translate-x-4' : 'translate-x-0'}`} />
      </div>
    </div>
  );
}
