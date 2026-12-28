import { createContext, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';



import { Routes, Route, Navigate, NavLink, Link, Outlet, useNavigate, useLocation, useParams, useSearchParams } from 'react-router-dom';



import { motion, AnimatePresence } from 'framer-motion';



import {



  BookOpen, LayoutDashboard, Library, BrainCircuit, NotebookTabs, Settings, Search,



  Bell, UserRound, Menu, X, PanelLeftClose, PanelLeftOpen, ChevronRight, ArrowUpRight,



  UploadCloud, Plus, FileText, Sparkles, MessageCircle, Mic2, Users, Bookmark,



  Highlighter, Clock3, CheckCircle2, AlertCircle, LoaderCircle, Send, Quote,



  LogOut, Moon, Sun, Trash2, Download, Headphones, ListFilter, SlidersHorizontal,



  Command, BookMarked, AudioLines, Volume2, PanelTop, RefreshCw, MoreHorizontal, Pin, Pencil, Copy



} from 'lucide-react';



import { api, fetchFile, uploadFile, clearSession, getToken, getUser, setSession } from './lib/api';
import * as pdfjsLib from 'pdfjs-dist';
import { TextLayer } from 'pdfjs-dist';
pdfjsLib.GlobalWorkerOptions.workerSrc = new URL('pdfjs-dist/build/pdf.worker.min.mjs', import.meta.url).toString();

import BorderGlow from './components/BorderGlow';

import LightRays from './components/LightRays';

import LatticeLoader from './components/LatticeLoader';
import Stepper, { Step } from './components/Stepper';
import PillNav from './components/PillNav';
import Mascot from './components/mascot/Mascot';
import { Square} from 'lucide-react';


const LitoContext = createContext(null);
const LitoLoadingContext = createContext(() => {});


const NAV = [



  { to: '/dashboard', label: 'Dashboard', icon: LayoutDashboard },



  { to: '/library', label: 'My Library', icon: Library },



  { to: '/workspace', label: 'My Workspace', icon: NotebookTabs },



];



const BOOK_TABS = [



  { key: 'reader', label: 'Reader', icon: BookOpen },



  { key: 'intelligence', label: 'Intelligence', icon: BrainCircuit },



  { key: 'characters', label: 'Characters', icon: Users },



  { key: 'voice', label: 'Voice', icon: AudioLines },



];








function getLitrovaVoiceAliases(language, gender) {
  const base = String(language || 'en').toLowerCase().split('-')[0];
  const names = {
    en: {
      male: ['Liam'],
      female: ['Clara']
    },
    hi: {
      male: ['मधुर', 'Madhur'],
      female: ['स्वरा', 'Swara']
    },
    mr: {
      male: ['मनोहर', 'Manohar'],
      female: ['आरोही', 'Aarohi', 'Arohi']
    }
  };
  return names[base]?.[gender] || [];
}

function findLitrovaVoice(voices, language, gender) {
  const base = String(language || 'en').toLowerCase().split('-')[0];
  const aliases = getLitrovaVoiceAliases(language, gender)
    .map(name => name.toLocaleLowerCase());

  const availableVoices = Array.isArray(voices) ? voices : [];
  const languageVoices = availableVoices.filter(voice =>
    String(voice.lang || '').toLowerCase().split('-')[0] === base
  );

  // Prefer Litrova's named voice, but never fail playback just because
  // a browser uses a slightly different display name for that voice.
  const preferredVoice = languageVoices.find(voice => {
    const voiceName = String(voice.name || '').toLocaleLowerCase();
    return aliases.some(alias => voiceName.includes(alias));
  });

  if (preferredVoice) return preferredVoice;

  // Fall back to a voice for the requested language. Prefer local voices
  // because they are generally available immediately in Edge/Windows.
  return languageVoices.find(voice => voice.localService) ||
    languageVoices[0] ||
    null;
}

function waitForLitrovaVoices(synth, language) {
  if (!synth || typeof synth.getVoices !== 'function') {
    return Promise.resolve([]);
  }

  const base = String(language || '').toLowerCase().split('-')[0];
  const existing = synth.getVoices();
  const hasRequestedLanguage = voices =>
    !base || voices.some(voice =>
      String(voice.lang || '').toLowerCase().split('-')[0] === base
    );

  if (existing.length && hasRequestedLanguage(existing)) {
    return Promise.resolve(existing);
  }

  return new Promise(resolve => {
    let finished = false;

    const finish = () => {
      if (finished) return;
      finished = true;
      synth.removeEventListener?.('voiceschanged', handleVoicesChanged);
      resolve(synth.getVoices() || []);
    };

    const handleVoicesChanged = () => {
      const currentVoices = synth.getVoices();
      if (currentVoices.length && hasRequestedLanguage(currentVoices)) finish();
    };

    synth.addEventListener?.('voiceschanged', handleVoicesChanged);
    // Edge sometimes fires voiceschanged late or not at all on first load.
    window.setTimeout(finish, 4000);
  });
}

function App() {



  const [theme, setTheme] = useState(localStorage.getItem('litrova_theme') || 'dark');



  const [user, setUser] = useState(getUser());



  const [books, setBooks] = useState([]);



  const [loadingBooks, setLoadingBooks] = useState(false);



  const [toast, setToast] = useState('');



  const [collapsed, setCollapsed] = useState(localStorage.getItem('litrova_sidebar') === 'collapsed');



  const [activeBook, setActiveBook] = useState(null);



  const navigate = useNavigate();



  const location = useLocation();



  const isAuth = !!getToken() && !!user;



  useEffect(() => { document.documentElement.dataset.theme = theme; localStorage.setItem('litrova_theme', theme); }, [theme]);



  useEffect(() => { localStorage.setItem('litrova_sidebar', collapsed ? 'collapsed' : 'expanded'); }, [collapsed]);



  useEffect(() => { if (user) loadBooks(); else setBooks([]); }, [user]);



  async function loadBooks() {



    setLoadingBooks(true);



    try { const data = await api('/books'); setBooks(data.books || []); }



    catch (error) { notify(error.message); }



    finally { setLoadingBooks(false); }



  }



  function notify(message) { setToast(message); window.clearTimeout(window.__litrovaToast); window.__litrovaToast = window.setTimeout(() => setToast(''), 3200); }



  function onAuth(session) { setSession(session.token, session.user); setUser(session.user); navigate('/dashboard'); }



  function logout() {
    const userId = getUser()?.id;

    // Clear local conversation pointers only. Database history is preserved.
    if (userId) {
      const prefix = `litrova_voice_conversation_${userId}_`;
      Object.keys(localStorage).forEach(key => {
        if (key.startsWith(prefix)) localStorage.removeItem(key);
      });
    }

    clearSession();
    setUser(null);
    setActiveBook(null);
    navigate('/');
    notify('You have been signed out.');
  }



 const bookRoute = location.pathname.match(/^\/(reader|intelligence|books)\/([^/]+)/);



  useEffect(() => { if (bookRoute?.[2]) { const found = books.find(b => String(b.id) === bookRoute[2]); if (found) setActiveBook(found); } }, [location.pathname, books]);







  return <div className="app-root">



    <AnimatePresence>{toast && <motion.div className="toast" initial={{ y: -14, opacity: 0 }} animate={{ y: 0, opacity: 1 }} exit={{ y: -14, opacity: 0 }}><CheckCircle2 size={16}/>{toast}</motion.div>}</AnimatePresence>



   
<Routes>

  <Route
    path="/"
    element={
      <Landing
        onStart={() => navigate(isAuth ? '/dashboard' : '/auth')}
      />
    }
  />

  <Route
    path="/auth"
    element={
      isAuth
        ? <Navigate to="/dashboard" replace />
        : <Auth onSuccess={onAuth} />
    }
  />

  {/* Protected App Routes */}
  <Route
    element={
      isAuth
        ? (
          <AppShell
            user={user}
            books={books}
            loadingBooks={loadingBooks}
            reloadBooks={loadBooks}
            activeBook={activeBook}
            setActiveBook={setActiveBook}
            collapsed={collapsed}
            setCollapsed={setCollapsed}
            theme={theme}
            setTheme={setTheme}
            onLogout={logout}
            notify={notify}
          />
        )
        : <Navigate to="/auth" replace />
    }
  >

    <Route
  path="/dashboard"
  element={
    <Dashboard
      user={user}
      books={books}
      loading={loadingBooks}
      onLitoMood={(mood) => {
        setLitoMood(mood);

        window.setTimeout(() => {
          setLitoMood('idle');
        }, 1800);
      }}
    />
  }
/>

    <Route
      path="library"
      element={
        <LibraryPage
          books={books}
          loading={loadingBooks}
          reload={loadBooks}
          notify={notify}
          setActiveBook={setActiveBook}
        />
      }
    />

    <Route
      path="reader/:bookId"
      element={
        <BookRoutePage
          kind="reader"
          books={books}
          activeBook={activeBook}
          setActiveBook={setActiveBook}
          setBooks={setBooks}
          notify={notify}
        />
      }
    />

    <Route
      path="intelligence/:bookId"
      element={
        <BookRoutePage
          kind="intelligence"
          books={books}
          activeBook={activeBook}
          setActiveBook={setActiveBook}
          notify={notify}
        />
      }
    />

    <Route
      path="books/:bookId/characters"
      element={
        <BookRoutePage
          kind="characters"
          books={books}
          activeBook={activeBook}
          setActiveBook={setActiveBook}
          notify={notify}
        />
      }
    />

    <Route
      path="books/:bookId/voice"
      element={
        <BookRoutePage
          kind="voice"
          books={books}
          activeBook={activeBook}
          setActiveBook={setActiveBook}
          notify={notify}
        />
      }
    />

    <Route
      path="workspace"
      element={<WorkspacePage books={books} />}
    />

    <Route
      path="settings/*"
      element={<SettingsPage user={user} theme={theme} setTheme={setTheme} onUserUpdate={(nextUser) => {
        setUser(nextUser);
        setSession(getToken(), nextUser);
      }} onLogout={logout} notify={notify} />}
    />

    <Route
      path="help"
      element={
        <PlaceholderPage
          icon={MessageCircle}
          title="Help & support"
          description="Guides and support resources will live here."
        />
      }
    />

  </Route>

  {/* Fallback Route */}
  <Route
    path="*"
    element={<Navigate to={isAuth ? '/dashboard' : '/'} replace />}
  />

</Routes>




  </div>;



}







function Brand({ small = false }) { return <Link to="/dashboard" className={`brand ${small ? 'brand-small' : ''}`}><span className="brand-mark"><BookOpen size={19}/><i/></span><span>litrova</span></Link>; }






function Landing({ onStart }) {
  return (
    <main className="landing-page">

      {/* FULL PAGE LIGHT RAYS BACKGROUND */}
      <div className="landing-rays-bg" aria-hidden="true">
        <LightRays
          className="landing-rays"
          raysOrigin="center"
          raysColor="#a9b99a"
          raysSpeed={0.08}
          lightSpread={0.5}
          rayLength={1.6}
          followMouse={true}
          noiseAmount={0.018}
          distortion={0.008}
        />
      </div>

      {/* NAVIGATION */}
      <nav className="landing-nav wrap" id="top">
        <PillNav
          logo={
            <img
              src="/litrova-logo.jpeg"
              alt="Litrova"
              className="landing-logo-image"
            />
          }
          logoHref="#top"
          items={[
            { label: 'Experience', href: '#experience' },
            { label: 'How it works', href: '#how' },
            { label: 'Our approach', href: '#principles' }
          ]}
          baseColor="#eee9de"
          pillColor="#829675"
          hoveredPillTextColor="#111610"
          pillTextColor="#eee9de"
          initialLoadAnimation={true}
        />

        <button className="button-container" onClick={onStart}>
          <span className="button-border">
            <span className="button-inner">
              Open Litrova <ArrowUpRight size={16} />
            </span>
          </span>
        </button>
      </nav>

      {/* HERO SECTION */}
      <section className="landing-hero wrap">

        <div className="hero-copy">
          <div className="eyebrow">
            <span /> A NEW WAY TO EXPERIENCE BOOKS
          </div>

          <h1>
            Some books deserve<br />
            a <em>conversation.</em>
          </h1>

          <p>
            Step inside the pages. Ask better questions, uncover
            hidden connections, and explore the ideas that stay with you.
          </p>

          <div className="hero-actions">
            <button className="button-container" onClick={onStart}>
              <span className="button-border">
                <span className="button-inner">
                  Enter your library <ArrowUpRight size={17} />
                </span>
              </span>
            </button>

            <a className="quiet-link" href="#how">
              Discover how it works <ChevronRight size={16} />
            </a>
          </div>

          <div className="hero-foot">
            <span className="tiny-orbit">
              <BookOpen size={14} />
            </span>
            A quieter, deeper way to read.
          </div>
        </div>

        {/* HERO BOOK ILLUSTRATION */}
        <div
          className="hero-visual"
          aria-label="Litrova book illustration"
        >
          <div className="visual-halo halo-a" />
          <div className="visual-halo halo-b" />

          <div className="floating-tag tag-a">
            <Sparkles size={14} /> Ideas, connected.
          </div>

          <div className="hero-book">
            <div className="hero-book-spine" />

            <div className="hero-book-cover">
              <span className="cover-symbol">L.</span>

              <span className="cover-heading">
                The art<br />
                of being<br />
                <i>human.</i>
              </span>

              <span className="cover-caption">
                A LITROVA READING EXPERIENCE
              </span>
            </div>
          </div>

          <div className="floating-tag tag-b">
            <Quote size={14} /> Every page has more to say.
          </div>

          <span className="visual-caption">
            READ · REFLECT · RESPOND
          </span>
        </div>
      </section>

      {/* OUR APPROACH */}
      <section className="landing-section wrap" id="principles">
        <div className="section-heading">
          <span className="eyebrow">OUR APPROACH</span>

          <h2>
            Read with curiosity.<br />
            <em>Understand with context.</em>
          </h2>

          <p>
            We believe books are more than pages. They are ideas,
            perspectives and connections worth exploring.
          </p>
        </div>

        <div className="feature-grid">
          <Feature
            n="01"
            icon={BookOpen}
            title="Stay close to the source"
            text="Explore answers alongside the passages and ideas that inspired them."
          />

          <Feature
            n="02"
            icon={BrainCircuit}
            title="Think beyond the page"
            text="Connect concepts, question assumptions and discover new perspectives."
          />

          <Feature
            n="03"
            icon={MessageCircle}
            title="Make reading personal"
            text="Follow your curiosity through conversations shaped around your books."
          />
        </div>
      </section>

      {/* EXPERIENCE SECTION */}
      <section className="landing-section wrap" id="experience">
        <div className="section-heading">
          <span className="eyebrow">BEYOND THE PAGE</span>

          <h2>
            Don't just read the story.<br />
            <em>Step into it.</em>
          </h2>

          <p>
            Litrova turns your books and documents into thoughtful companions.
            Bring your curiosity; the pages bring the context.
          </p>
        </div>

        <div className="feature-grid">
          <Feature
            n="01"
            icon={UploadCloud}
            title="Bring your book"
            text="Upload a PDF and let Litrova prepare its ideas and passages for exploration."
          />

          <Feature
            n="02"
            icon={MessageCircle}
            title="Start a conversation"
            text="Ask questions in your own words. Follow a thought wherever it leads."
          />

          <Feature
            n="03"
            icon={Quote}
            title="Go to the source"
            text="Explore the passages behind an answer and keep the book in view."
          />
        </div>
      </section>

      {/* FINAL CTA */}
      <section className="landing-cta wrap" id="how">
        <div>
          <span className="eyebrow">YOUR NEXT CHAPTER</span>

          <h2>
            A library that<br />
            <em>talks back.</em>
          </h2>
        </div>

        <button
          className="button-container button-container-invert"
          onClick={onStart}
        >
          <span className="button-border">
            <span className="button-inner">
              Start exploring <ArrowUpRight size={17} />
            </span>
          </span>
        </button>
      </section>

      {/* FOOTER */}
      <footer className="landing-footer wrap">
        <Brand />
        <span>Where Books Come Alive.</span>
        <span>© 2026 Litrova</span>
      </footer>

    </main>
  );
}




function Feature({ n, icon: Icon, title, text }) { return <BorderGlow className="feature-glow" backgroundColor="#fbf8f1" borderRadius={15} glowRadius={18} glowIntensity={0.38} glowColor="84 18 52" colors={["#69765d", "#b8ad8d", "#d8dfce"]}><article className="feature-card"><div className="feature-top"><span>{n}</span><Icon size={20}/></div><h3>{title}</h3><p>{text}</p></article></BorderGlow>; }







function LitoComp({ mood = "idle" }) {
  const messages = {
    idle: "Hey there! I'm Lito. Ready to explore a new story?",
    wave: "Hey there! I'm Lito. Ready to explore a new story?",
    curious: "Ooh, are you trying to login?",
    shy: "Your secret is safe with me!",
    thinking: "Just a little moment...",
    error: "Oops! Let's try again.",
    happy: "Yay! Welcome to Litrova!"
  };

  const moodMap = {
    idle: "idle",
    curious: "surprised",
    shy: "shy",
    thinking: "think",
    error: "confused",
    wave: "wave",
    happy: "happy"
  };

  return (
    <div className={`lito-stage lito-${mood}`}>
      <motion.div
        className="lito-message"
        key={messages[mood]}
        initial={{ opacity: 0, y: 8 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.3 }}
      >
        {messages[mood] || messages.idle}
      </motion.div>

      <Mascot
        mood={moodMap[mood] || "idle"}
        size={180}
        followPointer={true}
        sleepAfter={30000}
        intro={false}
      />
    </div>
  );
}







function Auth({ onSuccess }) {
  const googleButtonRef = useRef(null);
  const [isExiting, setIsExiting] = useState(false);
  const [mode, setMode] = useState('login');
  const [form, setForm] = useState({
    name: '',
    email: '',
    password: ''
  });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [litoMood, setLitoMood] = useState('wave');

useEffect(() => {
  if (litoMood !== 'wave') return;

  const timer = window.setTimeout(() => {
    setLitoMood('idle');
  }, 2500);

  return () => window.clearTimeout(timer);
}, [litoMood]);


useEffect(() => {
  const clientId = import.meta.env.VITE_GOOGLE_CLIENT_ID;

  if (!clientId || !googleButtonRef.current) {
    setError('Google login is not configured.');
    return;
  }

  let cancelled = false;

  const initializeGoogle = () => {
    if (cancelled || !window.google?.accounts?.id || !googleButtonRef.current) {
      return;
    }

    window.google.accounts.id.initialize({
      client_id: clientId,

      callback: async (response) => {
        if (busy) return;

        setBusy(true);
        setError('');
        setLitoMood('thinking');

        try {
          const data = await api('/auth/google', {
            method: 'POST',
            body: JSON.stringify({
              credential: response.credential
            })
          });

          setLitoMood('happy');

          await new Promise(resolve => {
            window.setTimeout(resolve, 900);
          });

          setIsExiting(true);

          await new Promise(resolve => {
            window.setTimeout(resolve, 650);
          });

          onSuccess(data);

        } catch (err) {
          setError(err.message);
          setLitoMood('error');
        } finally {
          setBusy(false);
        }
      }
    });

    googleButtonRef.current.innerHTML = '';

    window.google.accounts.id.renderButton(
      googleButtonRef.current,
      {
        type: 'standard',
        theme: 'outline',
        size: 'large',
        text: 'continue_with',
        shape: 'rectanglar',
        width: 340,
        logo_alignment: 'left'
      }
    );
  };

  if (window.google?.accounts?.id) {
    initializeGoogle();
  } else {
    let script = document.querySelector(
      'script[src="https://accounts.google.com/gsi/client"]'
    );

    if (!script) {
      script = document.createElement('script');
      script.src = 'https://accounts.google.com/gsi/client';
      script.async = true;
      script.defer = true;
      document.head.appendChild(script);
    }

    script.addEventListener('load', initializeGoogle);
    script.addEventListener('error', () => {
      if (!cancelled) {
        setError('Unable to load Google login. Please try again.');
      }
    });

    if (script.dataset.loaded === 'true') {
      initializeGoogle();
    } else {
      script.addEventListener('load', () => {
        script.dataset.loaded = 'true';
      }, { once: true });
    }
  }

  return () => {
    cancelled = true;
  };
}, []);


  async function submit(e) {
    e.preventDefault();
    setBusy(true);
    setError('');
    setLitoMood('thinking');

    try {
      const data = await api(`/auth/${mode}`, {
        method: 'POST',
        body: JSON.stringify(form)
      });

      setLitoMood('happy');

// Let Lito finish the happy reaction
await new Promise(resolve => {
  window.setTimeout(resolve, 900);
});

// Slide the login page out
setIsExiting(true);

await new Promise(resolve => {
  window.setTimeout(resolve, 650);
});

onSuccess(data);
    } catch (err) {
      setError(err.message);
      setLitoMood('error');
    } finally {
      setBusy(false);
    }
  }

  function updateField(field, value) {
    setForm(current => ({ ...current, [field]: value }));
    if (error) {
      setError('');
      setLitoMood('curious');
    }
  }

  return (
   <motion.main
  className="auth-screen litrova-lines-bg"
  initial={{ x: 0 }}
  animate={{ x: isExiting ? '-100%' : 0 }}
  
  transition={{
    duration: 0.65,
    ease: [0.76, 0, 0.24, 1]
  }}
  style={{ willChange: isExiting ? 'transform' : 'auto' }}
>

      <section className="auth-main">
        <Link to="/" className="quiet-link">← Back to home</Link>

        <div className="auth-card">
          <LitoComp mood={litoMood}/>

          <span className="eyebrow">
            {mode === 'login' ? 'WELCOME BACK' : 'BEGIN YOUR STORY'}
          </span>

          <h2>
            {mode === 'login'
              ? 'Return to your library.'
              : 'Create your account.'}
          </h2>

          <p>
            {mode === 'login'
              ? 'Your next conversation is waiting.'
              : 'A thoughtful reading space, made yours.'}
          </p>


        


          <form onSubmit={submit}>
            {mode === 'signup' && (
              <label>
                Your name
                <input
                  required
                  minLength="2"
                  value={form.name}
                  onFocus={() => setLitoMood('curious')}
                  onChange={e => updateField('name', e.target.value)}
                  placeholder="Your name"
                />
              </label>
            )}

            <label>
              Email address
              <input
                required
                type="email"
                value={form.email}
                onFocus={() => setLitoMood('curious')}
                onChange={e => updateField('email', e.target.value)}
                placeholder="you@example.com"
                autoComplete="username"
              />
            </label>

            <label>
              Password
              <input
                required
                minLength="8"
                type="password"
                value={form.password}
                onFocus={() => setLitoMood('curious')}
                onChange={e => updateField('password', e.target.value)}
                placeholder="At least 8 characters"
                autoComplete={
                  mode === 'login'
                    ? 'current-password'
                    : 'new-password'
                }
              />
            </label>

            {error && (
              <div className="form-error">
                <AlertCircle size={15} />
                {error}
              </div>
            )}

            <button className="button-solid full" disabled={busy}>
              {busy
                ? 'Please wait…'
                : mode === 'login'
                  ? 'Sign in'
                  : 'Create account'}
              <ArrowUpRight size={16} />
            </button>
          </form>



          <div className="google-login-section">
  <div
    ref={googleButtonRef}
    className="google-button-container"
  />

  <div className="auth-divider">
    <span>OR CONTINUE WITH EMAIL</span>
  </div>
</div>

          <p className="auth-switch">
            {mode === 'login'
              ? 'New to Litrova?'
              : 'Already have an account?'}

            <button
              onClick={() => {
                setMode(mode === 'login' ? 'signup' : 'login');
                setError('');
                setLitoMood('idle');
              }}
            >
              {mode === 'login' ? 'Create an account' : 'Sign in'}
            </button>
          </p>

          <div className="privacy-note">
            <CheckCircle2 size={15} />
            Your library is private to your account.
          </div>
        </div>
      </section>
    </motion.main>
  );
}









function SidebarBookCover({ book, index = 0 }) {
  const [cover, setCover] = useState(() => getStoredBookCover(book.id));
  useEffect(() => {
    let active = true;
    const cached = getStoredBookCover(book.id);
    if (cached) { setCover(cached); return () => { active = false; }; }
    createBookCover(book).then(image => { if (active) setCover(image); }).catch(() => {});
    return () => { active = false; };
  }, [book.id]);
  return <span className={`sidebar-book-cover mini-book mini-book-${index % 4} ${cover ? 'has-cover' : ''}`}>
    {cover ? <img src={cover} alt="" loading="lazy"/> : <BookOpen size={15}/>}
  </span>;
}

function AppShell({ user, books, loadingBooks, reloadBooks, activeBook, setActiveBook, collapsed, setCollapsed, theme, setTheme, onLogout, notify }) {



  const [mobileOpen, setMobileOpen] = useState(false); const [sidebarSections, setSidebarSections] = useState(() => { try { return JSON.parse(localStorage.getItem('litrova_sidebar_sections') || '{"space":true,"books":true,"preferences":true}'); } catch { return { space: true, books: true, preferences: true }; } }); const [litoMood, setLitoMood] = useState('idle'); const litoRef = useRef(null); const [searchOpen, setSearchOpen] = useState(false); const [search, setSearch] = useState(''); const [bookMenuId, setBookMenuId] = useState(null); const [bookMenuPosition, setBookMenuPosition] = useState({ top: 0, left: 0 }); const [pinnedBookIds, setPinnedBookIds] = useState(() => { try { return JSON.parse(localStorage.getItem('litrova_pinned_books') || '[]').map(String); } catch { return []; } }); const location = useLocation(); const navigate = useNavigate();


const [litoLoadingTasks, setLitoLoadingTasks] = useState({});

  const setLitoLoading = (task, active) => {
    setLitoLoadingTasks(current => {
      if (current[task] === active) return current;
      const next = { ...current };
      if (active) next[task] = true;
      else delete next[task];
      return next;
    });
  };

  const hasLitoLoadingTask = Object.keys(litoLoadingTasks).length > 0;

  useEffect(() => {
    let timer;

    if (hasLitoLoadingTask) {
      setLitoMood('loading');
      return;
    }

    if (location.pathname.startsWith('/reader/')) {
      setLitoMood('reading');
      return;
    }

    if (location.pathname !== '/dashboard') {
      setLitoMood('idle');
      return;
    }

    if (loadingBooks) {
      setLitoMood('loading');
      return;
    }

    setLitoMood('wave');
    timer = window.setTimeout(() => setLitoMood('idle'), 2500);

    return () => window.clearTimeout(timer);
  }, [location.pathname, loadingBooks, hasLitoLoadingTask]);


 const isBookPath = /^\/(reader|intelligence|books)\//.test(location.pathname);



  const currentBookId = location.pathname.split('/').filter(Boolean)[1];



  const currentBook = books.find(b => String(b.id) === currentBookId) || activeBook;



  const results = useMemo(() => { const q = search.toLowerCase(); return books.filter(b => b.title?.toLowerCase().includes(q)); }, [books, search]);



  useEffect(() => { function onKey(e) { if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); setSearchOpen(true); } if (e.key === 'Escape') setSearchOpen(false); } window.addEventListener('keydown', onKey); return () => window.removeEventListener('keydown', onKey); }, []);



  function toggleSidebarSection(section) {
    setSidebarSections(current => {
      const next = { ...current, [section]: !current[section] };
      localStorage.setItem('litrova_sidebar_sections', JSON.stringify(next));
      return next;
    });
  }

  function chooseBook(book) { setActiveBook(book); setSearchOpen(false); setSearch(''); setBookMenuId(null); }
  function togglePinnedBook(bookId) {
    const id = String(bookId);
    setPinnedBookIds(current => { const next = current.includes(id) ? current.filter(item => item !== id) : [...current, id]; localStorage.setItem('litrova_pinned_books', JSON.stringify(next)); return next; });
    setBookMenuId(null);
    notify(pinnedBookIds.includes(id) ? 'Book unpinned.' : 'Book pinned to your sidebar.');
  }
  async function renameBook(book) {
    const nextTitle = window.prompt('Enter a new name for this book:', book.title || '');
    if (nextTitle === null) return;
    const title = nextTitle.trim();
    if (!title) { notify('Book name cannot be empty.'); return; }
    if (title.length > 180) { notify('Book name must be 180 characters or fewer.'); return; }
    if (title === book.title) { setBookMenuId(null); return; }
    try { await api(`/books/${book.id}`, { method: 'PATCH', body: JSON.stringify({ title }) }); await reloadBooks(); setBookMenuId(null); notify('Book renamed successfully.'); }
    catch (error) { notify(error.message || 'Could not rename this book.'); }
  }
  async function deleteBook(book) {
    if (!window.confirm(`Delete “${book.title}” from your library? This cannot be undone.`)) return;
    try {
      await api(`/books/${book.id}`, { method: 'DELETE' });
      setPinnedBookIds(current => { const next = current.filter(id => id !== String(book.id)); localStorage.setItem('litrova_pinned_books', JSON.stringify(next)); return next; });
      setBookMenuId(null);
      if (String(currentBook?.id) === String(book.id)) { setActiveBook(null); navigate('/library'); }
      await reloadBooks(); notify('Book deleted from your library.');
    } catch (error) { notify(error.message || 'Could not delete this book.'); }
  }
  const orderedBooks = [...books].sort((a,b) => Number(pinnedBookIds.includes(String(b.id))) - Number(pinnedBookIds.includes(String(a.id))));



  return (
  <motion.div
    className={`app-shell ${collapsed ? 'sidebar-collapsed' : ''}`}
    initial={{ opacity: 0, y: 10 }}
    animate={{ opacity: 1, y: 0 }}
    transition={{
      duration: 0.55,
      ease: 'easeOut'
    }}
  >

    
<LightRays
  className="app-shell-rays"
  raysOrigin="top-center"
  raysColor="#a9b99a"
  raysSpeed={0.08}
  lightSpread={0.5}
  rayLength={1.6}
  followMouse={true}
  noiseAmount={0.018}
  distortion={0.008}
/>


    <aside className={`app-sidebar ${mobileOpen ? 'mobile-open' : ''}`} aria-label="Main sidebar">
      <div className="sidebar-top">
        <Brand/>
        <button className="icon-btn collapse-btn" title={collapsed ? 'Expand sidebar' : 'Collapse sidebar'} aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'} onClick={() => setCollapsed(!collapsed)}>
          {collapsed ? <PanelLeftOpen size={18}/> : <PanelLeftClose size={18}/>}
        </button>
        <button className="icon-btn mobile-close" aria-label="Close navigation" onClick={() => setMobileOpen(false)}><X size={19}/></button>
      </div>

      <section className="sidebar-group">
        <button className="sidebar-section-toggle" aria-expanded={sidebarSections.space} onClick={() => toggleSidebarSection('space')}>
          <span className="sidebar-section-label">YOUR SPACE</span><ChevronRight size={14}/>
        </button>
        {sidebarSections.space && <nav className="primary-nav" aria-label="Your space">
          {NAV.map(item => <NavLink key={item.to} to={item.to} title={collapsed ? item.label : undefined} className={({isActive}) => `nav-item ${isActive ? 'active' : ''}`} onClick={() => setMobileOpen(false)}>
            <item.icon size={18}/><span>{item.label}</span>
          </NavLink>)}
        </nav>}
      </section>

      <section className="sidebar-group sidebar-books-group">
        <button className="sidebar-section-toggle books-label" aria-expanded={sidebarSections.books} onClick={() => toggleSidebarSection('books')}>
          <span className="sidebar-section-label">RECENT BOOKS <span className="sidebar-count">{books.length}</span></span><ChevronRight size={14}/>
        </button>
        {sidebarSections.books && <div className="sidebar-book-list">
          {orderedBooks.slice(0, 6).map((book, i) => <div key={book.id} className={`sidebar-book-row ${String(currentBook?.id) === String(book.id) ? 'active' : ''} ${pinnedBookIds.includes(String(book.id)) ? 'is-pinned' : ''}`}>
            <Link to={`/intelligence/${book.id}`} title={collapsed ? book.title : undefined} className="sidebar-book" onClick={() => { chooseBook(book); setMobileOpen(false); }}>
              <SidebarBookCover book={book} index={i}/>
              <span className="sidebar-book-copy"><span className="sidebar-book-title">{book.title}</span><small>{book.page_count || '—'} pages</small></span>
            </Link>
            <button className="sidebar-book-menu-trigger" aria-label={`Options for ${book.title}`} title="Book options" aria-haspopup="menu" aria-expanded={bookMenuId === String(book.id)} onClick={e => { e.preventDefault(); e.stopPropagation(); if (bookMenuId === String(book.id)) { setBookMenuId(null); return; } const rect = e.currentTarget.getBoundingClientRect(); const menuWidth = 204; const menuHeight = 158; const left = Math.min(rect.right + 8, window.innerWidth - menuWidth - 12); const top = Math.max(12, Math.min(rect.top - 4, window.innerHeight - menuHeight - 12)); setBookMenuPosition({top,left}); setBookMenuId(String(book.id)); }}>
              <MoreHorizontal size={17}/>
            </button>
            {bookMenuId === String(book.id) && createPortal(<><button className="book-menu-dismiss" aria-label="Close book options" onClick={() => setBookMenuId(null)}/><div className="book-options-menu" role="menu" style={{top:bookMenuPosition.top,left:bookMenuPosition.left}}>
              <button role="menuitem" onClick={() => togglePinnedBook(book.id)}><Pin size={15}/>{pinnedBookIds.includes(String(book.id)) ? 'Unpin' : 'Pin'}</button>
              <button role="menuitem" onClick={() => renameBook(book)}><Pencil size={15}/>Rename</button>
              <div className="book-menu-divider"/>
              <button role="menuitem" className="danger" onClick={() => deleteBook(book)}><Trash2 size={15}/>Delete</button>
            </div></>, document.body)}
          </div>)}
          {!books.length && !loadingBooks && <span className="sidebar-empty">Your books will appear here</span>}
          {books.length > 6 && <Link to="/library" className="sidebar-view-all" onClick={() => setMobileOpen(false)}>View all books <ArrowUpRight size={13}/></Link>}
        </div>}
      </section>

      <div className="sidebar-bottom">
        <section className="sidebar-group sidebar-preferences-group">
          <button className="sidebar-section-toggle" aria-expanded={sidebarSections.preferences} onClick={() => toggleSidebarSection('preferences')}>
            <span className="sidebar-section-label">PREFERENCES</span><ChevronRight size={14}/>
          </button>
          {sidebarSections.preferences && <NavLink to="/settings" title={collapsed ? 'Settings' : undefined} className={({isActive}) => `nav-item ${isActive ? 'active' : ''}`} onClick={() => setMobileOpen(false)}><Settings size={18}/><span>Settings</span></NavLink>}
        </section>
        <div className="profile-mini">
          <UserAvatar user={user} className="avatar" />
          <span className="profile-name"><b>{user.name || 'Reader'}</b><small>Personal library</small></span>
          <button className="icon-btn signout-btn" title="Sign out" aria-label="Sign out" onClick={onLogout}><LogOut size={16}/></button>
        </div>
      </div>
    </aside>

    {mobileOpen && <button className="mobile-scrim" aria-label="Close navigation" onClick={()=>setMobileOpen(false)}/>}



    <div className="app-main"><header className="topbar"><button className="icon-btn mobile-menu-btn" onClick={()=>setMobileOpen(true)}><Menu size={20}/></button><div className="breadcrumbs"><span>Litrova</span><ChevronRight size={14}/><b>{isBookPath ? (currentBook?.title || 'Book workspace') : pageName(location.pathname)}</b></div><div className="topbar-actions"><nav className="bubble-menu" aria-label="Quick actions"><button
  type="button"
  className="bubble-menu-item"
  onClick={() => {
    navigate('/library');
    window.setTimeout(() => {
      litoRef.current?.react('happy', 1800);
    }, 100);
  }}
>
  <Plus size={14}/><span>Add Book</span>
</button>
<button
  type="button"
  className="bubble-menu-item"
  onClick={() => {
    navigate('/library?upload=1');

    window.setTimeout(() => {
      litoRef.current?.react('happy', 1800);
    }, 100);
  }}
>
  <UploadCloud size={14}/>
  <span>Upload PDF</span>
</button>
<button
  type="button"
  className="bubble-menu-item"
  onClick={() => {
    const book = currentBook || books[0];

    if (book) {
      setActiveBook(book);
      navigate(`/intelligence/${book.id}`);

      window.setTimeout(() => {
        litoRef.current?.react('think', 1800);
      }, 100);
    } else {
      navigate('/library');
      notify('Upload a book first to start an AI chat.');
    }
  }}
>
  <MessageCircle size={14}/>
  <span>AI Chat</span>
</button>
<button
  type="button"
  className="bubble-menu-item"
  onClick={() => {
    navigate('/library');

    window.setTimeout(() => {
      litoRef.current?.react('happy', 1800);
    }, 100);
  }}
>
  <Library size={14}/>
  <span>My Library</span>
</button></nav><button className="global-search" onClick={()=>setSearchOpen(true)}><Search size={16}/><span>Search anything...</span><kbd>Ctrl K</kbd></button><button className="icon-btn" title="Toggle theme" onClick={()=>setTheme(theme==='light'?'dark':'light')}>{theme==='light'?<Moon size={18}/>:<Sun size={18}/>}</button><button className="icon-btn notification-btn" title="Notifications" onClick={()=>notify('You are all caught up.')}><Bell size={18}/><i/></button><button type="button" className="icon-btn top-profile-btn" title="Open settings" aria-label="Open settings" onClick={() => navigate('/settings')}><UserAvatar user={user} className="avatar top-avatar" /></button></div></header>



      {isBookPath && currentBook && <BookContextHeader book={currentBook} />}



      <LitoContext.Provider value={litoRef}>
        <LitoLoadingContext.Provider value={setLitoLoading}>
          <main className="page-content">
            <OutletFallback />
          </main>
        </LitoLoadingContext.Provider>
      </LitoContext.Provider>



    </div>



    {searchOpen && <div className="modal-backdrop" onMouseDown={e=>{if(e.target===e.currentTarget)setSearchOpen(false)}}><div className="search-modal"><div className="search-modal-input"><Search size={19}/><input autoFocus placeholder="Search your books..." value={search} onChange={e=>setSearch(e.target.value)}/><kbd>ESC</kbd></div><div className="search-results">{results.map(book=><Link key={book.id} to={`/intelligence/${book.id}`} onClick={()=>chooseBook(book)}><span className="mini-book"><BookOpen size={15}/></span><span><b>{book.title}</b><small>{book.page_count || '—'} pages · Your library</small></span><ArrowUpRight size={16}/></Link>)}{!results.length && <p className="muted">{books.length?'No matching books found.':'Upload a book to start searching your library.'}</p>}</div><div className="search-modal-foot"><span><Command size={13}/> Search across your library</span><span>Press ESC to close</span></div></div></div>}

    {createPortal(
  <Mascot
  ref={litoRef}
  mood={litoMood}
    size={180}
    followPointer={true}
    sleepAfter={60000}
    intro={false}
    palette="lito"
    draggable={true}
  />,
  document.body
)}

    </motion.div>
);

}



// Outlet is kept in a tiny component to make the shell markup easier to scan.



function OutletFallback(){ return <Outlet/>; }



function pageName(path) { if(path.startsWith('/dashboard'))return 'Dashboard'; if(path.startsWith('/library'))return 'My Library'; if(path.startsWith('/workspace'))return 'My Workspace'; if(path.startsWith('/settings'))return 'Settings'; return 'Litrova'; }



function BookContextHeader({ book }) { const { bookId } = useParams(); const id = bookId || book.id; const path = useLocation().pathname; const active = path.includes('/characters')?'characters':path.includes('/voice')?'voice':path.startsWith('/reader')?'reader':'intelligence'; return <div className="book-context"><div className="book-context-info"><div className="context-cover"><BookOpen size={21}/></div><div><b>{book.title}</b><small>{book.page_count || '—'} pages <span>·</span> {book.status === 'ready' ? 'Ready to explore' : (book.status || 'Book workspace')}</small></div></div><nav className="book-tabs">{BOOK_TABS.map(tab=>{const to=tab.key==='reader'?`/reader/${id}`:tab.key==='intelligence'?`/intelligence/${id}`:`/books/${id}/${tab.key}`;return <NavLink key={tab.key} to={to} className={active===tab.key?'active':''}><tab.icon size={16}/><span>{tab.label}</span></NavLink>})}</nav></div>; }







function Dashboard({ user, books, loading, onLitoMood }) {

  const litoRef = useContext(LitoContext);

  const recent = [...books].slice(0,3); const totalPages = books.reduce((sum,b)=>sum+(Number(b.page_count)||0),0);



  return <div className="page-stack"><PageIntro eyebrow="YOUR READING HOME" title={<>A little more room<br/>for <em>curiosity.</em></>} description={`Welcome back, ${user.name?.split(' ')[0] || 'reader'}. What would you like to explore today?`} 
  action={
  <Link
    className="button-solid"
    to="/library"
    onClick={() => {
  console.log('Add a book clicked!');
  console.log('Lito Ref:', litoRef.current);

  window.setTimeout(() => {
    console.log('Triggering happy reaction...');
    litoRef.current?.react('happy', 1800);
  }, 100);
}}
  >
    <Plus size={17}/> Add a book
  </Link>
}/>



    <div className="stats-grid"><Stat icon={Library} label="Books in library" value={loading?'—':books.length}/><Stat icon={BookOpen} label="Pages in your library" value={loading?'—':totalPages.toLocaleString()}/><Stat icon={MessageCircle} label="Conversations" value="—" note="Coming with chat history"/><Stat icon={Clock3} label="Reading activity" value="—" note="Activity tracking planned"/></div>



    <section className="section-block"><div className="section-title-row"><div><span className="eyebrow">PICK UP WHERE YOU LEFT OFF</span><h2>Recently added</h2></div><Link
  className="text-action"
  to="/library"
  onClick={() => {
    window.setTimeout(() => {
      litoRef.current?.react('happy', 1800);
    }, 100);
  }}
>
  View library <ArrowUpRight size={15}/>
</Link></div>{recent.length?<div className="dashboard-books">{recent.map((book,i)=><BookCard key={book.id} book={book} index={i}/>)}</div>:<EmptyState icon={BookOpen} title="Your library starts with a page." text="Upload a PDF to begin exploring ideas, passages and conversations." action={<Link className="button-solid" to="/library"><UploadCloud size={16}/> Upload your first book</Link>}/>}</section>



    
<section className="dashboard-lower">
  <div className="quiet-panel">

    <div className="quiet-panel-main">
      <span className="eyebrow">A THOUGHT TO KEEP</span>

      <h3>
        Reading is not just about finding answers.
        It's about discovering better questions.
      </h3>

      <p>
        Keep a note, follow an idea, or ask Litrova to look closer.
      </p>
    </div>

    <div className="quiet-panel-aside">
      <span className="eyebrow">A NOTE FOR CURIOUS MINDS</span>

      <h4>
        Every book has a world waiting to be explored.
      </h4>

      <p>
        Take your time. Follow your curiosity.
        Sometimes, one little idea can change the way you see everything.
      </p>

      <span className="quiet-panel-signature">
        Keep exploring. Keep wondering.
      </span>
    </div>

  </div>
</section>




  </div>;



}



function Stat({ icon: Icon, label, value, note }) { return <article className="stat-card"><span className="stat-icon"><Icon size={18}/></span><span className="stat-label">{label}</span><b>{value}</b>{note&&<small>{note}</small>}</article>; }



function PageIntro({ eyebrow, title, description, action }) { return <div className="page-intro"><div><span className="eyebrow">{eyebrow}</span><h1>{title}</h1><p>{description}</p></div>{action&&<div className="page-intro-action">{action}</div>}</div>; }




// Shared cache for Dashboard and My Library
const bookCoverCache = new Map();
const bookCoverRequests = new Map();

function getStoredBookCover(bookId) {
  const key = String(bookId);

  if (bookCoverCache.has(key)) {
    return bookCoverCache.get(key);
  }

  try {
    const stored = localStorage.getItem(`litrova_cover_${key}`);

    if (stored) {
      bookCoverCache.set(key, stored);
      return stored;
    }
  } catch (error) {
    console.warn('Could not read cached book cover:', error);
  }

  return '';
}

function createBookCover(book) {
  const key = String(book.id);
  const cached = getStoredBookCover(key);

  if (cached) return Promise.resolve(cached);

  // Prevent duplicate PDF processing
  if (bookCoverRequests.has(key)) {
    return bookCoverRequests.get(key);
  }

  const request = (async () => {
    let pdfDocument;

    try {
      const file = await fetchFile(`/books/${book.id}/file`);
      const data = await file.arrayBuffer();

      pdfDocument = await pdfjsLib.getDocument({ data }).promise;

      const firstPage = await pdfDocument.getPage(1);
      const baseViewport = firstPage.getViewport({ scale: 1 });

      const scale = Math.min(
        280 / baseViewport.width,
        380 / baseViewport.height,
        0.72
      );

      const viewport = firstPage.getViewport({ scale });

      const canvas = document.createElement('canvas');
      const context = canvas.getContext('2d', { alpha: false });

      if (!context) throw new Error('Canvas is unavailable.');

      canvas.width = Math.ceil(viewport.width);
      canvas.height = Math.ceil(viewport.height);

      await firstPage.render({
        canvasContext: context,
        viewport
      }).promise;

      const image = canvas.toDataURL('image/jpeg', 0.76);

      canvas.width = 0;
      canvas.height = 0;

      // Save in memory
      bookCoverCache.set(key, image);

      // Persist across route changes and browser restarts
      try {
        localStorage.setItem(`litrova_cover_${key}`, image);
      } catch (error) {
        console.warn('Could not persist book cover:', error);
      }

      return image;
    } finally {
      if (pdfDocument) {
        try {
          await pdfDocument.destroy();
        } catch {
          // PDF may already be closed
        }
      }
    }
  })();

  bookCoverRequests.set(key, request);

  request.finally(() => {
    if (bookCoverRequests.get(key) === request) {
      bookCoverRequests.delete(key);
    }
  }).catch(() => {});

  return request;
}

function BookCoverThumbnail({ book, index = 0 }) {
  const [cover, setCover] = useState(
    () => getStoredBookCover(book.id)
  );

  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let active = true;

    setFailed(false);

    const cached = getStoredBookCover(book.id);

    if (cached) {
      setCover(cached);
      return () => {
        active = false;
      };
    }

    setCover('');

    createBookCover(book)
      .then(image => {
        if (active) setCover(image);
      })
      .catch(error => {
        console.warn(
          `Could not create cover for ${book.title}:`,
          error
        );

        if (active) setFailed(true);
      });

    return () => {
      active = false;
    };
  }, [book.id]);

  return (
    <Link
      to={`/intelligence/${book.id}`}
      className={`book-cover-card cover-tone-${index % 4} ${
        cover ? 'has-real-cover' : ''
      }`}
      aria-label={`Open ${book.title}`}
    >
      {cover ? (
        <img
          className="book-cover-thumbnail"
          src={cover}
          alt={`${book.title} front cover`}
          loading="eager"
        />
      ) : (
        <>
          <span className="cover-monogram">L.</span>
          <BookOpen size={27} />
          <b>{book.title}</b>
          <small>
            {failed ? 'LITROVA LIBRARY' : 'LOADING COVER'}
          </small>
        </>
      )}
    </Link>
  );
}


function BookCard({ book, index=0 }) {
  return <BorderGlow className="book-card-glow" backgroundColor="#fbf8f1" borderRadius={12} glowRadius={16} glowIntensity={0.32} glowColor="84 18 52" colors={["#69765d", "#b8ad8d", "#d8dfce"]}>
    <motion.article className="book-card" initial={{opacity:0,y:12}} animate={{opacity:1,y:0}} transition={{delay:index*.05}}>
      <BookCoverThumbnail book={book} index={index}/>
      <div className="book-card-info"><b>{book.title}</b><small>{book.page_count || '—'} pages · {book.status==='ready'?'Ready':book.status}</small><Link to={`/reader/${book.id}`} className="text-action">Open book <ArrowUpRight size={14}/></Link></div>
    </motion.article>
  </BorderGlow>;
}



function EmptyState({ icon: Icon, title, text, action }) { return <div className="empty-state"><span className="empty-icon"><Icon size={24}/></span><h3>{title}</h3><p>{text}</p>{action}</div>; }







function LibraryPage({ books, loading, reload, notify, setActiveBook }) {
  const setLitoLoading = useContext(LitoLoadingContext);


const litoRef = useContext(LitoContext);


  const [query,setQuery]=useState(''); const [file,setFile]=useState(null); const [title,setTitle]=useState(''); const [uploading,setUploading]=useState(false); const [filter,setFilter]=useState('all'); const [searchParams,setSearchParams]=useSearchParams(); const uploadInputRef=useRef(null);



  useEffect(()=>{if(searchParams.get('upload')==='1'){uploadInputRef.current?.click();setSearchParams({}, {replace:true});}},[searchParams,setSearchParams]);



  const filtered=books.filter(b=>b.title?.toLowerCase().includes(query.toLowerCase())&&(filter==='all'||(filter==='ready'?b.status==='ready':b.status!=='ready')));



 async function uploadSelectedFile() {
  if (!file) return false;

  setUploading(true);
  setLitoLoading('pdf-upload', true);

  try {
    const body = new FormData();
    body.append('file', file);
    body.append('title', title);

    const result = await api('/books/upload', {
      method: 'POST',
      body
    });

    notify(result.message || 'Book uploaded.');
    await reload();

    return true;
  } catch (err) {
    notify(err.message);
    return false;
  } finally {
    setUploading(false);
    setLitoLoading('pdf-upload', false);
  }
}



  return <div className="page-stack"><PageIntro eyebrow="YOUR PERSONAL COLLECTION" title={<>A library of <em>possibilities.</em></>} description="Every book is a new conversation waiting to happen." action={<label className="button-solid upload-label"><Plus size={17}/> Add a book<input ref={uploadInputRef} type="file" accept="application/pdf,.pdf" hidden onChange={e=>setFile(e.target.files?.[0]||null)}/></label>}/>



    <div className="library-toolbar"><div className="input-search"><Search size={17}/><input placeholder="Search your library..." value={query} onChange={e=>setQuery(e.target.value)}/></div><div className="filter-control"><ListFilter size={16}/><select value={filter} onChange={e=>setFilter(e.target.value)}><option value="all">All books</option><option value="ready">Ready</option><option value="processing">Processing</option></select></div><button className="icon-btn bordered" onClick={reload} title="Refresh library"><RefreshCw size={17}/></button></div>



    {file&&<section className="upload-stepper-card" aria-label="Prepare a book upload"><div className="upload-stepper-heading"><div><span className="eyebrow">ADD TO YOUR LIBRARY</span><h3>Let's prepare your book.</h3></div><button type="button" className="icon-btn" aria-label="Cancel upload" onClick={()=>{setFile(null);setTitle('');}}><X size={17}/></button></div><Stepper
  initialStep={1}
  onFinalStepCompleted={uploadSelectedFile}
  nextButtonText="Continue"
  backButtonText="Back"
  nextButtonProps={{ disabled: uploading }}
  completedContent={
    <div className="upload-success">
      <CheckCircle2 size={38} />
      <span className="eyebrow">UPLOAD COMPLETE</span>
      <h4>Your book is uploaded successfully!</h4>
      <p>Please refresh your library to see it.</p>
      <button
        className="button-solid"
        onClick={() => {
          setFile(null);
          setTitle('');
        }}
      >
        Done
      </button>
    </div>
  }
><Step><div className="upload-step-content"><span className="upload-step-number">01 / FILE</span><h4>Your document is selected</h4><div className="upload-file upload-file-step"><FileText size={22}/><span><b>{file.name}</b><small>{(file.size/1024/1024).toFixed(1)} MB · PDF document</small></span></div><p>Litrova will extract the text and prepare it for book conversations.</p></div></Step><Step><div className="upload-step-content"><span className="upload-step-number">02 / DETAILS</span><h4>Give your book a name</h4><label className="upload-title-field">Book title <span>Optional</span><input value={title} onChange={e=>setTitle(e.target.value)} maxLength={180} placeholder="e.g. Dracula by Bram Stoker"/></label><p>You can leave this blank and use the uploaded file name.</p></div></Step><Step><div className="upload-step-content"><span className="upload-step-number">03 / READY</span><h4>Everything looks ready.</h4><div className="upload-review-row"><FileText size={19}/><div><b>{title.trim()||file.name.replace(/\.pdf$/i,'')}</b><small>{(file.size/1024/1024).toFixed(1)} MB · PDF</small></div></div><p>Choose Complete to upload your document and start processing it.</p>{uploading&&<div className="upload-processing"><LatticeLoader label="Preparing your book" color="#69765d" cellSize={5} fontSize={11} showTimer={false}/></div>}</div></Step></Stepper></section>}



    {loading?<div className="loading-state"><LatticeLoader label="Loading your library" color="#69765d" cellSize={7} fontSize={12} showTimer={false}/></div>:filtered.length?<div className="library-grid">{filtered.map((book,i)=><BookCard key={book.id} book={book} index={i}/>)}</div>:<EmptyState icon={Library} title={books.length?'No books match your search.':'Your library is waiting for its first book.'} text={books.length?'Try a different title or filter.':'Add a text-based PDF and Litrova will prepare it for exploration.'} action={!books.length?<label className="button-solid upload-label"><UploadCloud size={16}/> Choose a PDF<input type="file" accept="application/pdf,.pdf" hidden onChange={e=>setFile(e.target.files?.[0]||null)}/></label>:null}/>}



  </div>;



}







function BookRoutePage({ kind, books, activeBook, setActiveBook, setBooks, notify }) {



  const { bookId }=useParams(); const book=books.find(b=>String(b.id)===bookId)||activeBook; const navigate=useNavigate();



  useEffect(()=>{if(book)setActiveBook(book);},[bookId,book]);



  if(!book)return <EmptyState icon={BookOpen} title="Book not found in this library." text="Return to your library and choose a book to continue." action={<Link className="button-solid" to="/library">Open library</Link>}/>;



  if(kind==='intelligence')return <IntelligencePage book={book} notify={notify}/>;



  if(kind==='reader')return <ReaderPage book={book} notify={notify} onPageCount={count=>setBooks?.(current=>current.map(item=>String(item.id)===String(book.id)?{...item,page_count:count}:item))}/>;



  if(kind==='characters')return <CharacterPage book={book}/>;



  return <VoicePage book={book}/>;



}



function PdfDocumentPage({ pdfDocument, pageNumber, zoom, readerTheme, onVisible, registerPage, onSelection }) {
  const wrapperRef = useRef(null);
  const canvasRef = useRef(null);
  const textLayerRef = useRef(null);
  const [shouldRender, setShouldRender] = useState(false);
  const [renderError, setRenderError] = useState('');

  useEffect(() => {
    const node = wrapperRef.current;
    if (!node) return undefined;
    const observer = new IntersectionObserver(entries => {
      if (entries.some(entry => entry.isIntersecting)) {
        setShouldRender(true);
        observer.disconnect();
      }
    }, { root: document.querySelector('.reader-pages-container'), rootMargin: '900px 0px' });
    observer.observe(node);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    if (!shouldRender || !pdfDocument || !canvasRef.current || !textLayerRef.current) return undefined;
    let cancelled = false;
    let renderTask;
    let pageProxy;
    async function render() {
      try {
        setRenderError('');
        pageProxy = await pdfDocument.getPage(pageNumber);
        if (cancelled) return;
        const canvas = canvasRef.current;
        const layer = textLayerRef.current;
        const context = canvas.getContext('2d');
        const baseViewport = pageProxy.getViewport({ scale: 1 });
        const frame = wrapperRef.current?.querySelector('.litrova-pdf-page');
        const availableWidth = Math.max(240, (frame?.clientWidth || 900) - 26);
        const fittedScale = Math.min(Math.min(850, availableWidth) / baseViewport.width, 1.8);
        const viewport = pageProxy.getViewport({ scale: fittedScale * zoom });
        const pixelRatio = Math.min(window.devicePixelRatio || 1, 2);
        canvas.width = Math.floor(viewport.width * pixelRatio);
        canvas.height = Math.floor(viewport.height * pixelRatio);
        canvas.style.width = `${Math.floor(viewport.width)}px`;
        canvas.style.height = `${Math.floor(viewport.height)}px`;
        layer.replaceChildren();
        layer.style.width = `${Math.floor(viewport.width)}px`;
        layer.style.height = `${Math.floor(viewport.height)}px`;
        layer.style.setProperty('--scale-factor', String(fittedScale * zoom));
        context.setTransform(pixelRatio, 0, 0, pixelRatio, 0, 0);
        renderTask = pageProxy.render({ canvasContext: context, viewport });
        await renderTask.promise;
        if (cancelled) return;
        const textContent = await pageProxy.getTextContent();
        if (cancelled) return;
        const textLayer = new TextLayer({ textContentSource: textContent, container: layer, viewport });
        await textLayer.render();
      } catch (error) {
        if (!cancelled && error?.name !== 'RenderingCancelledException') setRenderError(error.message || 'Could not render this page.');
      }
    }
    render();
    return () => { cancelled = true; if (renderTask) renderTask.cancel(); };
  }, [shouldRender, pdfDocument, pageNumber, zoom]);

  return <article ref={node => { wrapperRef.current = node; registerPage(pageNumber, node); }} className="reader-scroll-page" data-page={pageNumber} onMouseUp={onSelection} onKeyUp={onSelection}>
    <div className={`litrova-pdf-page reading-theme-${readerTheme} ${pageNumber === 1 ? 'reader-cover-page' : ''}`}>
      {shouldRender ? <div className="litrova-pdf-document">
        <canvas ref={canvasRef} className="litrova-pdf-canvas" aria-label={`Page ${pageNumber}`}/>
        <div ref={textLayerRef} className="litrova-pdf-text-layer"/>
      </div> : <div className="pdf-page-placeholder">Preparing page {pageNumber}…</div>}
      {renderError && <div className="pdf-page-placeholder pdf-viewer-error">{renderError}</div>}
    </div>
    <span className="reader-scroll-page-number">{pageNumber}</span>
  </article>;
}

function ReaderPage({ book, notify, onPageCount }) {
  const setLitoLoading = useContext(LitoLoadingContext);
  const [searchParams] = useSearchParams();
  const initialPage = Math.max(1, Number(searchParams.get('page')) || 1);
  const [page, setPage] = useState(initialPage);
  const [pageInput, setPageInput] = useState(String(initialPage));
  const [pageCount, setPageCount] = useState(Number(book.page_count) || 0);
  const [note, setNote] = useState('');
  const [selectedText, setSelectedText] = useState('');
  const [selectedPage, setSelectedPage] = useState(initialPage);
  const [saved, setSaved] = useState(false);
  const [pdfLoading, setPdfLoading] = useState(true);
  const [pdfError, setPdfError] = useState('');
  const [pdfDocument, setPdfDocument] = useState(null);
  const [preferences, setPreferences] = useState({ fontSize: 'medium', readingTheme: 'light', defaultReadingMode: 'scroll' });
  const [preferencesLoading, setPreferencesLoading] = useState(true);
  const [zoomOverride, setZoomOverride] = useState(null);
  const scrollContainerRef = useRef(null);
  const pageElementsRef = useRef(new Map());

  useEffect(() => {
    let active = true;
    api('/profile').then(data => {
      if (active && data.preferences) setPreferences(data.preferences);
    }).catch(error => {
      if (active) console.warn('Could not load reading preferences:', error.message);
    }).finally(() => { if (active) setPreferencesLoading(false); });
    return () => { active = false; };
  }, []);

  useEffect(() => {
    let active = true;
    let loadedDocument;
    setPdfLoading(true);
    setLitoLoading('reader-pdf', true);
    setPdfError('');
    setPdfDocument(null);
    fetchFile(`/books/${book.id}/file`)
      .then(blob => blob.arrayBuffer())
      .then(data => pdfjsLib.getDocument({ data }).promise)
      .then(async doc => {
        loadedDocument = doc;
        if (!active) { await doc.destroy(); return; }
        setPdfDocument(doc);
        setPageCount(doc.numPages);
        const correctedPage = Math.min(Math.max(1, initialPage), doc.numPages);
        setPage(correctedPage);
        setPageInput(String(correctedPage));
        setSelectedPage(correctedPage);
        if (Number(book.page_count) !== doc.numPages) {
          try {
            await api(`/books/${book.id}/page-count`, { method: 'PATCH', body: JSON.stringify({ pageCount: doc.numPages }) });
            onPageCount?.(doc.numPages);
          } catch (error) {
            console.warn('Could not sync PDF page count:', error.message);
            onPageCount?.(doc.numPages);
          }
        }
      })
      .catch(error => { if (active) setPdfError(error.message || 'Could not read this PDF.'); })
      .finally(() => { if (active) setPdfLoading(false); setLitoLoading('reader-pdf', false); });
    return () => { active = false; setLitoLoading('reader-pdf', false); if (loadedDocument) loadedDocument.destroy(); };
  }, [book.id]);

  const zoom = zoomOverride ?? ({ small: 0.9, medium: 1, large: 1.12 }[preferences.fontSize] || 1);
  const isScrollMode = preferences.defaultReadingMode === 'scroll';

  useEffect(() => {
    if (!isScrollMode || !pdfDocument) return;
    const target = pageElementsRef.current.get(initialPage);
    if (target) target.scrollIntoView({ block: 'start' });
  }, [isScrollMode, pdfDocument, initialPage]);

  useEffect(() => {
    if (!isScrollMode || !pdfDocument) return;
    const node = scrollContainerRef.current;
    if (!node) return;
    const updateCurrentPage = () => {
      const containerTop = node.getBoundingClientRect().top;
      let nearestPage = page;
      let nearestDistance = Infinity;
      pageElementsRef.current.forEach((element, number) => {
        if (!element) return;
        const distance = Math.abs(element.getBoundingClientRect().top - containerTop - 12);
        if (distance < nearestDistance) { nearestDistance = distance; nearestPage = number; }
      });
      if (nearestPage !== page) {
        setPage(nearestPage);
        setPageInput(String(nearestPage));
      }
    };
    node.addEventListener('scroll', updateCurrentPage, { passive: true });
    updateCurrentPage();
    return () => node.removeEventListener('scroll', updateCurrentPage);
  }, [isScrollMode, pdfDocument, pageCount]);

  useEffect(() => {
    try {
      const bookmarks = JSON.parse(localStorage.getItem('litrova_bookmarks') || '[]');
      setSaved(bookmarks.some(item => String(item.bookId) === String(book.id) && Number(item.page) === page));
    } catch { setSaved(false); }
  }, [book.id, page]);

  useEffect(() => { setSelectedText(''); setNote(''); setSelectedPage(page); window.getSelection()?.removeAllRanges(); }, [page]);

  function registerPage(number, node) {
    if (node) pageElementsRef.current.set(number, node);
    else pageElementsRef.current.delete(number);
  }

  function captureSelection(event) {
    const selection = window.getSelection();
    if (!selection || selection.isCollapsed || !selection.rangeCount) return;
    const pageNode = event?.currentTarget;
    const pageNumber = Number(pageNode?.dataset?.page) || page;
    const range = selection.getRangeAt(0);
    if (!pageNode?.contains(selection.anchorNode) && !pageNode?.contains(selection.focusNode) && !pageNode?.contains(range.commonAncestorContainer)) return;
    const text = selection.toString().replace(/\u00a0/g, ' ').replace(/[ \t]+\n/g, '\n').trim();
    if (text) { setSelectedText(text); setSelectedPage(pageNumber); }
  }

  function goToPage(value) {
    const requested = Number.parseInt(String(value), 10);
    if (!Number.isInteger(requested) || requested < 1 || requested > pageCount) {
      notify(`Enter a page number between 1 and ${pageCount || 'the available pages'}.`);
      setPageInput(String(page)); return;
    }
    setPage(requested); setPageInput(String(requested));
    if (isScrollMode) pageElementsRef.current.get(requested)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }

  function toggleBookmark() {
    let current = [];
    try { current = JSON.parse(localStorage.getItem('litrova_bookmarks') || '[]'); } catch { /* reset malformed local data */ }
    const exists = current.some(item => String(item.bookId) === String(book.id) && Number(item.page) === page);
    const next = exists ? current.filter(item => !(String(item.bookId) === String(book.id) && Number(item.page) === page)) : [{ bookId: book.id, bookTitle: book.title, page, createdAt: new Date().toISOString() }, ...current];
    localStorage.setItem('litrova_bookmarks', JSON.stringify(next)); setSaved(!exists); notify(exists ? 'Bookmark removed.' : `Page ${page} bookmarked.`);
  }

  function saveNote() {
    const cleanNote = note.trim(); const cleanSelection = selectedText.trim();
    if (!cleanNote && !cleanSelection) return;
    let old = [];
    try { old = JSON.parse(localStorage.getItem('litrova_notes') || '[]'); } catch { /* reset malformed local data */ }
    localStorage.setItem('litrova_notes', JSON.stringify([{ id: crypto.randomUUID?.() || `${Date.now()}-${Math.random()}`, bookId: book.id, bookTitle: book.title, page: selectedPage || page, selectedText: cleanSelection, note: cleanNote, createdAt: new Date().toISOString() }, ...old]));
    window.dispatchEvent(new Event('litrova-notes-updated')); setSelectedText(''); setNote(''); window.getSelection()?.removeAllRanges(); notify('Passage and note saved to My Workspace.');
  }

  function changeZoom(direction) { setZoomOverride(current => Math.max(0.75, Math.min(1.4, (current ?? zoom) + direction))); }
  function renderPdfPages() {
    const pageNumbers = isScrollMode ? Array.from({ length: pageCount }, (_, index) => index + 1) : [page];
    return pageNumbers.map(number => <PdfDocumentPage key={`${book.id}-${number}`} pdfDocument={pdfDocument} pageNumber={number} zoom={zoom} readerTheme={preferences.readingTheme} registerPage={registerPage} onSelection={captureSelection}/>);
  }

  return <div className={`reader-workspace reader-mode-${preferences.defaultReadingMode}`}>
    <div className="reader-toolbar">
      <div><span className="eyebrow">READING ROOM</span><b>{book.title}</b><small className="reader-status">{pdfLoading ? 'Opening your PDF…' : pdfError ? 'PDF unavailable' : `${pageCount} pages · Page ${page} of ${pageCount}`}{preferencesLoading ? ' · Loading preferences…' : ''}</small></div>
      <div className="reader-tools">
        <button className="icon-btn bordered" title="Decrease reading zoom" onClick={() => changeZoom(-0.08)}>A−</button>
        <button className="icon-btn bordered" title="Increase reading zoom" onClick={() => changeZoom(0.08)}>A+</button>
        <button className={`icon-btn bordered ${saved ? 'is-saved' : ''}`} title={saved ? 'Remove bookmark' : 'Bookmark page'} onClick={toggleBookmark}><Bookmark size={17} fill={saved ? 'currentColor' : 'none'}/></button>
        <button className="icon-btn bordered" title="Download original PDF" onClick={async()=>{try{const blob=await fetchFile(`/books/${book.id}/file`);const url=URL.createObjectURL(blob);const link=document.createElement('a');link.href=url;link.download=book.original_file_name||`${book.title}.pdf`;link.click();URL.revokeObjectURL(url);}catch(error){notify(error.message);}}}><Download size={17}/></button>
      </div>
    </div>

    <div className="reader-layout">
      <aside className="reader-toc">
        <span className="eyebrow">CONTENTS</span><b>Document navigation</b>
        <p>{isScrollMode ? 'Scroll through the complete book.' : 'Move through your book one page at a time.'}</p>
        <div className="reader-page-jump"><label htmlFor="reader-page-input">Go to page</label>
          <form onSubmit={event => { event.preventDefault(); goToPage(pageInput); }}>
            <input id="reader-page-input" type="number" inputMode="numeric" min="1" max={pageCount || undefined} step="1" value={pageInput} onChange={event => setPageInput(event.target.value)} disabled={pdfLoading || !!pdfError}/>
            <button className="button-solid" type="submit" disabled={pdfLoading || !!pdfError}>Go</button>
          </form>
        </div>
        <div className="toc-placeholder"><BookOpen size={16}/>{pageCount ? `${pageCount} pages in this document` : 'Reading PDF details…'}</div>
        <div className="reader-preference-summary"><small>YOUR READING SETUP</small><span>{preferences.fontSize} text · {preferences.readingTheme} theme</span><span>{isScrollMode ? 'Continuous scroll' : 'Paged reading'}</span></div>
      </aside>

      <section className="reader-page-area">
        {pdfLoading && <div className="litrova-pdf-page"><div className="pdf-viewer-state"><LatticeLoader label="Opening your book" color="#69765d" cellSize={6} fontSize={12} showTimer={false}/></div></div>}
        {!pdfLoading && pdfError && <div className="litrova-pdf-page"><div className="pdf-viewer-state pdf-viewer-error"><AlertCircle size={25}/><h3>Could not open this PDF</h3><p>{pdfError}</p><button className="button-outline" onClick={()=>window.location.reload()}><RefreshCw size={15}/> Try again</button></div></div>}
        {!pdfLoading && !pdfError && pdfDocument && <div ref={scrollContainerRef} className={`reader-pages-container ${isScrollMode ? 'is-scroll-mode' : 'is-paged-mode'}`}>
          {renderPdfPages()}
        </div>}
        {!isScrollMode && <div className="page-controls">
          <button className="button-outline" disabled={page <= 1 || pdfLoading || !!pdfError} onClick={() => goToPage(page - 1)}>← Previous</button>
          <span>Page <b>{page}</b> of <b>{pageCount || '—'}</b></span>
          <button className="button-outline" disabled={page >= pageCount || pdfLoading || !!pdfError} onClick={() => goToPage(page + 1)}>Next page →</button>
        </div>}
        {isScrollMode && <div className="reader-scroll-hint">Continuous reading · Scroll to move through pages</div>}
      </section>

      <aside className="reader-notes">
        <span className="eyebrow">YOUR NOTES</span><b>Keep a thought</b>
        {selectedText && <div className="selected-passage"><div><Quote size={14}/> SELECTED PASSAGE · PAGE {selectedPage}</div><p>{selectedText}</p><button type="button" className="clear-selection" onClick={()=>setSelectedText('')}>Clear passage</button></div>}
        <textarea placeholder={`Write a note about page ${selectedPage || page}...`} value={note} onChange={event => setNote(event.target.value)}/>
        <button className="button-solid" onClick={saveNote} disabled={!note.trim() && !selectedText.trim()}>Save to My Workspace</button>
        <p>Select text in the PDF, then add your own thought. Both are saved together.</p>
      </aside>
    </div>
  </div>;
}


function cleanIntelligenceAnswer(text) {
  return String(text || '')
    // Remove source references
    .replace(/\[\s*source\s*\d+\s*\]/gi, '')
    .replace(/\[\s*source\s*:\s*\d+\s*\]/gi, '')

    // Remove Markdown headings and formatting
    .replace(/^\s{0,3}#{1,6}\s*/gm, '')
    .replace(/\*\*(.*?)\*\*/gs, '$1')
    .replace(/__(.*?)__/gs, '$1')
    .replace(/(?<!\*)\*([^*\n]+)\*(?!\*)/g, '$1')
    .replace(/~~(.*?)~~/gs, '$1')
    .replace(/`{1,3}/g, '')

    // Remove Markdown list markers
    .replace(/^\s*[-•]\s+/gm, '')
    .replace(/^\s*\d+[.)]\s+/gm, '')

    // Clean spacing
    .replace(/[ \t]{2,}/g, ' ')
    .replace(/\n[ \t]+/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}


function IntelligencePage({ book, notify }) {
  const litoRef = useContext(LitoContext);



  const [input, setInput] = useState('');



  const [messages, setMessages] = useState([]);



  const [sources, setSources] = useState([]);



  const [conversationId, setConversationId] = useState(null);

  

  const [conversations, setConversations] = useState([]);



  const [sending, setSending] = useState(false);
  const typingTimerRef = useRef(null);

  const [characters, setCharacters] = useState([]);
  const [selectedCharacterId, setSelectedCharacterId] = useState('');

  const [loadingHistory, setLoadingHistory] = useState(true);

  const chatMessagesRef = useRef(null);
  const [speakingMessageIndex, setSpeakingMessageIndex] = useState(null);
  const speechRequestRef = useRef(0);

  useEffect(() => {
    if (speakingMessageIndex !== null) {
      litoRef.current?.setMood('speaking');
    } else {
      litoRef.current?.setMood('idle');
    }
  }, [speakingMessageIndex, litoRef]);

  useEffect(() => {
    const chat = chatMessagesRef.current;
    if (!chat) return;
    chat.scrollTo({ top: chat.scrollHeight, behavior: 'smooth' });
  }, [messages, sending]);

  useEffect(() => {
    return () => window.speechSynthesis?.cancel();
  }, []);

  function detectSpeechLanguage(userText, answerText) {
    // Detect from the user's question first. The generated answer is often English
    // text even when the user asked in Hindi/Hinglish or Marathi.
    const sample = String(userText || '').toLowerCase();
    const tokens = sample
      .replace(/[^\p{L}\p{N}\s]/gu, ' ')
      .split(/\s+/)
      .filter(Boolean);

    const hindiWords = new Set([
      'hai', 'hain', 'tha', 'thi', 'the', 'kya', 'kyu', 'kyun', 'ka', 'ki',
      'ke', 'ko', 'se', 'mein', 'me', 'mujhe', 'mera', 'meri', 'mere', 'aap',
      'tum', 'tumhe', 'batao', 'bataiye', 'samjhao', 'samjha', 'kaise', 'karo',
      'karna', 'chahiye', 'nahi', 'nahin', 'aur', 'ab', 'yeh', 'woh', 'iska',
      'iske', 'uska', 'baare', 'bare', 'par', 'ek', 'acha', 'accha'
    ]);

    const marathiWords = new Set([
      'aahe', 'ahe', 'ahet', 'kay', 'kaay', 'mala', 'majha', 'majhi', 'maze',
      'maza', 'tu', 'tumhi', 'tumhala', 'kasa', 'kashi', 'kase', 'sang',
      'sanga', 'kara', 'karaycha', 'karaychi', 'karu', 'aapan', 'ani', 'pan',
      'madhye', 'kuthe', 'kadhi', 'zala', 'zale', 'pahije', 'nako', 'hotay',
      'hota', 'hote'
    ]);

    const hindiScore = tokens.filter(word => hindiWords.has(word)).length;
    const marathiScore = tokens.filter(word => marathiWords.has(word)).length;

    const hasMarathiScript =
      /(?:मला|आहे|काय|कसे|कशी|सांगा|माझा|माझी|मध्ये|आणि|पाहिजे)/u.test(sample);
    const hasHindiScript =
      /(?:मुझे|है|क्या|बताओ|कैसे|क्यों|मेरा|मेरी|और|चाहिए)/u.test(sample);

    if (hasMarathiScript || (marathiScore >= 2 && marathiScore > hindiScore)) {
      return 'mr-IN';
    }

    if (hasHindiScript || hindiScore >= 2) {
      return 'hi-IN';
    }

    return 'en-IN';
  }

  async function speakMessage(content, index) {
    const text = cleanIntelligenceAnswer(content);
    if (!text || !('speechSynthesis' in window)) return;

    const synth = window.speechSynthesis;

    if (speakingMessageIndex === index) {
      speechRequestRef.current += 1;
      synth.cancel();
      setSpeakingMessageIndex(null);
      return;
    }

    const requestId = ++speechRequestRef.current;
    synth.cancel();
    setSpeakingMessageIndex(null);

    const relatedUserMessage = [...messages.slice(0, index)]
      .reverse()
      .find(message => message.role === 'user');

    const speechLanguage = detectSpeechLanguage(
      relatedUserMessage?.content || '',
      content
    );
    const voiceGender = localStorage.getItem('litrova_voice_gender') || 'female';

    const voices = await waitForLitrovaVoices(synth, speechLanguage);
    if (requestId !== speechRequestRef.current) return;

    const selectedVoice = findLitrovaVoice(voices, speechLanguage, voiceGender);

    if (!selectedVoice) {
      console.error('Litrova voice unavailable:', {
        speechLanguage,
        voiceGender,
        availableVoices: voices.map(voice => ({ name: voice.name, lang: voice.lang }))
      });
      setSpeakingMessageIndex(null);
      return;
    }

    const utterance = new SpeechSynthesisUtterance(text);
    utterance.voice = selectedVoice;
    utterance.lang = selectedVoice.lang || speechLanguage;
    utterance.rate = 1;
    utterance.pitch = 1;

    utterance.onstart = () => {
      if (requestId === speechRequestRef.current) {
        setSpeakingMessageIndex(index);
      }
    };

    const finish = () => {
      if (requestId === speechRequestRef.current) {
        setSpeakingMessageIndex(null);
      }
    };

    utterance.onend = finish;
    utterance.onerror = event => {
      console.error('Intelligence speech error:', event.error);
      finish();
    };

    // Edge may discard an utterance queued in the same task as cancel().
    window.setTimeout(() => {
      if (requestId !== speechRequestRef.current) return;
      synth.resume();
      synth.speak(utterance);
    }, 180);
  }


async function copyMessage(content) {
  const cleanText = cleanIntelligenceAnswer(content);


if (!cleanText) return;

try {
await navigator.clipboard.writeText(cleanText);
notify('Answer copied!');
} catch (error) {
console.error('Could not copy answer:', error);
notify('Could not copy answer. Please try again.');
}
}



  async function loadConversationList(selectLatest = true) {



    const data = await api(`/chat/conversations?bookId=${encodeURIComponent(book.id)}`);



    const items = data.conversations || [];



    setConversations(items);



    if (selectLatest && items.length) await openConversation(items[0].id);



    else if (!items.length) {



      setConversationId(null);



      setMessages([]);



      setSources([]);



    }



  }







  async function openConversation(id) {



    setLoadingHistory(true);



    try {



      const data = await api(`/chat/conversations/${id}`);



      setConversationId(id);



      setMessages((data.messages || []).map(m => ({



        id: m.id,



        role: m.role,



        content: m.content,



        sources: m.sources || []



      })));



      const lastAssistant = [...(data.messages || [])].reverse().find(m => m.role === 'assistant');



      setSources(lastAssistant?.sources || []);



    } catch (error) {



      notify(error.message || 'Could not load this conversation.');



    } finally {



      setLoadingHistory(false);



    }



  }







  useEffect(() => {



    let cancelled = false;



    async function init() {



      setLoadingHistory(true);



      setConversationId(null);



      setMessages([]);



      setSources([]);



      try {



        const data = await api(`/chat/conversations?bookId=${encodeURIComponent(book.id)}`);



        if (cancelled) return;



        const items = data.conversations || [];



        setConversations(items);



        if (items.length) {



          const latest = await api(`/chat/conversations/${items[0].id}`);



          if (cancelled) return;



          setConversationId(items[0].id);



          setMessages((latest.messages || []).map(m => ({ id: m.id, role: m.role, content: m.content, sources: m.sources || [] })));



          const lastAssistant = [...(latest.messages || [])].reverse().find(m => m.role === 'assistant');



          setSources(lastAssistant?.sources || []);



        }



      } catch (error) {



        if (!cancelled) notify(error.message || 'Could not load conversation history.');



      } finally {



        if (!cancelled) setLoadingHistory(false);



      }



    }



    init();



    return () => { cancelled = true; };



  }, [book.id]);



useEffect(() => {
  let cancelled = false;

  async function loadCharacters() {
    try {
      const data = await api(`/books/${book.id}/characters`);

      if (!cancelled) {
        setCharacters(data.characters || []);
      }
    } catch (error) {
      console.error('Could not load characters:', error);
    }
  }

  setCharacters([]);
  setSelectedCharacterId('');
  loadCharacters();

  return () => {
    cancelled = true;
  };
}, [book.id]);



  function startNewConversation() {



    if (sending) return;



    setConversationId(null);



    setMessages([]);



    setSources([]);



    setInput('');



  }







  async function send(e) {



    e?.preventDefault();



    if (!input.trim() || sending) return;



    const question = input.trim();



    const prior = messages;



    setMessages([...prior, { role: 'user', content: question }]);



    setInput('');
setSending(true);

// Cancel pending typing timer
clearTimeout(typingTimerRef.current);
typingTimerRef.current = null;

// Keep Lito thinking while AI generates the answer
litoRef.current?.setMood('think');



    try {



      const data = await api('/chat', {



        method: 'POST',



        body: JSON.stringify({
  bookId: book.id,
  question,
  conversationId,
  characterId: selectedCharacterId || null
})



      });



      setConversationId(data.conversationId);



      setMessages(current => [
  ...current,
  {
    role: 'assistant',
    content: data.answer,
    sources: data.sources || []
  }
]);

setSources(data.sources || []);

// AI response received — stop thinking
litoRef.current?.setMood('idle');
litoRef.current?.react('happy', 1800);

const list = await api(
  `/chat/conversations?bookId=${encodeURIComponent(book.id)}`
);

setConversations(list.conversations || []);



    } catch (err) {


      litoRef.current?.setMood('idle');
      litoRef.current?.react('confused', 1800);


      setMessages(current => [...current, { role: 'assistant', content: `I couldn't complete that request: ${err.message}` }]);



      if (err.conversationId) setConversationId(err.conversationId);



  } finally {
    setSending(false);
  }



  }







  async function deleteConversation(id) {



    if (sending) return;



    try {



      await api(`/chat/conversations/${id}`, { method: 'DELETE' });



      const remaining = conversations.filter(item => item.id !== id);



      setConversations(remaining);



      if (conversationId === id) {



        if (remaining.length) await openConversation(remaining[0].id);



        else startNewConversation();



      }



      notify('Conversation deleted.');



    } catch (error) { notify(error.message); }



  }







  return <div className="intelligence-layout">



    <aside className="conversation-rail">



      <div className="conversation-rail-head"><div><span className="eyebrow">YOUR HISTORY</span><h3>Conversations</h3></div><button className="button-solid conversation-new" onClick={startNewConversation} disabled={sending}><Plus size={14}/> New</button></div>



      <div className="conversation-list">



        {conversations.map(item => <div className={`conversation-item ${conversationId === item.id ? 'active' : ''}`} key={item.id}>



          <button className="conversation-select" onClick={() => openConversation(item.id)} disabled={loadingHistory || sending}>



            <b>{item.title || 'New conversation'}</b>



            <small>{item.message_count || 0} messages</small>



            <span>{item.last_message || 'No messages yet'}</span>



          </button>



          <button className="conversation-delete" title="Delete conversation" onClick={() => deleteConversation(item.id)} disabled={sending}><Trash2 size={14}/></button>



        </div>)}



        {!conversations.length && !loadingHistory && <p className="conversation-empty">Your book conversations will appear here.</p>}



        {loadingHistory && <p className="conversation-empty">Loading history…</p>}



      </div>



    </aside>



    <section className="intelligence-chat">



      <div className="intelligence-heading"><span className="eyebrow">BOOK INTELLIGENCE</span><h1>Think beyond<br/><em>the page.</em></h1><p>Ask questions, untangle concepts and follow ideas through <b>{book.title}</b>.</p></div>



      {!messages.length && !loadingHistory && <div className="prompt-suggestions"><button onClick={() => setInput('Give me a concise summary of this book.')}><Sparkles size={15}/> Summarize this book</button><button onClick={() => setInput('What are the most important ideas in this book?')}><BrainCircuit size={15}/> Key ideas</button><button onClick={() => setInput('Explain the central concept in simple language.')}><MessageCircle size={15}/> Explain a concept</button></div>}



      <div className="chat-messages" ref={chatMessagesRef}>



        {loadingHistory && <p className="muted">Restoring your conversation…</p>}



        {messages.map((m, i) => (
  <div
    key={m.id || `${m.role}-${i}`}
    className={`chat-message ${m.role}`}
  >
    <span className="chat-avatar">
      {m.role === 'assistant'
        ? <BookOpen size={16}/>
        : <UserRound size={16}/>}
    </span>

    <div>
      <small>{m.role === 'assistant' ? 'Litrova' : 'You'}</small>

      <p>
        {m.role === 'assistant'
          ? cleanIntelligenceAnswer(m.content)
          : m.content}
      </p>

      {m.role === 'assistant' && (
        <div
          className="chat-message-actions"
          style={{ display: 'flex', alignItems: 'center', gap: '8px' }}
        >
          <button
            type="button"
            className="icon-btn chat-speak-btn"
            title={speakingMessageIndex === i ? 'Stop speaking' : 'Listen to answer'}
            aria-label={speakingMessageIndex === i ? 'Stop speaking' : 'Listen to answer'}
            onClick={() => speakMessage(m.content, i)}
          >
            {speakingMessageIndex === i
              ? <Square size={16} fill="currentColor"/>
              : <Volume2 size={16}/>}
          </button>

          <button
            type="button"
            className="icon-btn chat-copy-btn"
            title="Copy answer"
            aria-label="Copy answer"
            onClick={() => copyMessage(m.content)}
          >
            <Copy size={16}/>
          </button>
        </div>
      )}
    </div>
  </div>
))}



        {sending && <div className="chat-message assistant"><span className="chat-avatar"><BookOpen size={16}/></span><div><small>Litrova</small><p className="muted"><LatticeLoader label="Thinking through the pages" pattern="dots" grid={3} color="#A9B99A" cellSize={7} gap={3} fontSize={11} glow glowColor="#A9B99A" showTimer={false}/></p></div></div>}



      </div>



      <form className="chat-composer" onSubmit={send}>
  <textarea
    rows="2"
    value={input}
    onChange={e => {
  setInput(e.target.value);

  if (!sending) {
    litoRef.current?.setMood('surprised');

    clearTimeout(typingTimerRef.current);

    typingTimerRef.current = setTimeout(() => {
      litoRef.current?.setMood('idle');
    }, 1000);
  }
}}
    onKeyDown={e => {
      if (e.key === 'Enter' && !e.shiftKey) {
        e.preventDefault();
        send();
      }
    }}
    placeholder={`Ask something about ${book.title}...`}
  />
  
<div className="chat-composer-footer">
  <span>
    <ShieldCheckIcon/> Grounded in your uploaded book
  </span>

  <div className="chat-composer-actions">
    <div className="chat-character-picker">
      <label htmlFor="chat-character">Character</label>

      <select
        id="chat-character"
        value={selectedCharacterId}
        onChange={e => setSelectedCharacterId(e.target.value)}
        disabled={!characters.length || sending}
      >
        <option value="">Select Character</option>

        {characters.map(character => (
          <option key={character.id} value={character.id}>
            {character.canonical_name}
          </option>
        ))}
      </select>
    </div>

    <button disabled={!input.trim() || sending || loadingHistory}>
      <Send size={17}/>
    </button>
  </div>
</div>

</form>



      <p className="chat-disclaimer">AI responses can make mistakes. Always check the cited passages.</p>



    </section>



    <aside className="source-rail"><div className="source-rail-head"><div><span className="eyebrow">BOOK CONTEXT</span><h3>Sources & passages</h3></div><Quote size={18}/></div>{sources.length ? sources.map(s => <article className="source-result" key={s.id}><small>SOURCE {s.id} · PAGE {s.pageStart || '?'}{s.pageEnd && s.pageEnd !== s.pageStart ? `–${s.pageEnd}` : ''}</small><p>{s.excerpt}…</p></article>) : <div className="source-empty"><FileText size={22}/><b>Your references will appear here</b><p>Ask a question and Litrova will show the passages used to shape its answer.</p></div>}<div className="source-trust"><CheckCircle2 size={15}/> Verify answers against the original text.</div></aside>



  </div>;



}



function ShieldCheckIcon(){return <CheckCircle2 size={13}/>;}




function CharacterPage({ book }) {
  const [characters, setCharacters] = useState([]);
  const [relationships, setRelationships] = useState([]);
  const [extraction, setExtraction] = useState(null);
  const [selectedCharacter, setSelectedCharacter] = useState(null);
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    let cancelled = false;

    async function loadCharacters() {
      setLoading(true);
      setError('');

      try {
        const data = await api(`/books/${book.id}/characters`);

        if (cancelled) return;

        setCharacters(data.characters || []);
        setRelationships(data.relationships || []);
        setExtraction(data.extraction || null);

        setSelectedCharacter(current => {
          if (!current) return null;
          return (data.characters || []).find(
            character => character.id === current.id
          ) || null;
        });
      } catch (err) {
        if (!cancelled) setError(err.message || 'Could not load characters.');
      } finally {
        if (!cancelled) setLoading(false);
      }
    }

    loadCharacters();

    return () => {
      cancelled = true;
    };
  }, [book.id]);

  const filteredCharacters = characters.filter(character => {
    const query = search.trim().toLowerCase();

    if (!query) return true;

    return [
      character.canonical_name,
      character.role,
      character.summary,
      ...(character.aliases || [])
    ].some(value => String(value || '').toLowerCase().includes(query));
  });

  const selectedRelationships = selectedCharacter
    ? relationships.filter(relationship =>
        relationship.source_character_id === selectedCharacter.id ||
        relationship.target_character_id === selectedCharacter.id
      )
    : [];

  const getInitials = name =>
    (name || '?')
      .split(' ')
      .filter(Boolean)
      .slice(0, 2)
      .map(part => part[0])
      .join('')
      .toUpperCase();



const formatCharacterValue = value => {
  if (value == null || value === '') return '';

  if (typeof value === 'string' || typeof value === 'number') {
    return String(value);
  }

  if (Array.isArray(value)) {
    return value.map(formatCharacterValue).filter(Boolean).join('\n');
  }

  if (typeof value === 'object') {
    return Object.entries(value)
      .map(([key, item]) => {
        const formatted = formatCharacterValue(item);
        return formatted ? `${key}: ${formatted}` : '';
      })
      .filter(Boolean)
      .join('\n');
  }

  return String(value);
};


  return (
    <div className="character-studio page-stack">
      <PageIntro
        eyebrow="CHARACTER STUDIO"
        title={<>Step inside<br /><em>the story.</em></>}
        description={`Explore the people and perspectives within ${book.title}.`}
      />

      <div className="character-stats">
        <div>
          <Users size={17} />
          <span><b>{characters.length}</b> Characters</span>
        </div>
        <div>
          <MessageCircle size={17} />
          <span><b>{relationships.length}</b> Relationships</span>
        </div>
        <div>
          <BookOpen size={17} />
          <span>
            <b>{extraction?.status || 'Unknown'}</b> Extraction
          </span>
        </div>
      </div>

      {error && (
        <div className="notice-line">
          <AlertCircle size={16} />
          {error}
          <button className="text-action" onClick={() => {
            setError('');
            setLoading(true);
            api(`/books/${book.id}/characters`)
              .then(data => {
                setCharacters(data.characters || []);
                setRelationships(data.relationships || []);
                setExtraction(data.extraction || null);
              })
              .catch(err => setError(err.message))
              .finally(() => setLoading(false));
          }}>
            Retry
          </button>
        </div>
      )}

      {loading ? (
        <div className="loading-state">
          <LoaderCircle className="spin" size={20} />
          Discovering the people in your book...
        </div>
      ) : characters.length === 0 ? (
        <div className="empty-state">
          <div className="empty-icon"><Users size={23} /></div>
          <h3>No characters found yet.</h3>
          <p>
            Character profiles will appear here once character extraction
            has completed for this book.
          </p>
          {extraction?.status && (
            <span className="eyebrow">
              EXTRACTION STATUS · {extraction.status}
            </span>
          )}
        </div>
      ) : (
        <div className="character-workspace">
          <section className="character-directory">
            <div className="character-directory-head">
              <div>
                <span className="eyebrow">THE CAST</span>
                <h2>Characters</h2>
              </div>
              <span className="character-count">{characters.length}</span>
            </div>

            <label className="character-search">
              <Search size={16} />
              <input
                value={search}
                onChange={event => setSearch(event.target.value)}
                placeholder="Find a character..."
              />
            </label>

            
<div className="character-grid">
  {filteredCharacters.map((character, index) => (
    <BorderGlow
      key={character.id}
      className="character-card-glow"
      backgroundColor="#292e26"
      borderRadius={12}
      glowRadius={16}
      glowIntensity={0.32}
      glowColor="84 18 52"
      colors={["#69765d", "#b8ad8d", "#d8dfce"]}
    >
      <motion.button
        type="button"
        className="character-card"
        initial={{ opacity: 0, y: 12 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ delay: index * 0.05 }}
        onClick={() => {
  console.log("CHARACTER CLICKED:", character.canonical_name);
  setSelectedCharacter(character);
}}
      >
        <span className={`character-card-avatar avatar-tone-${index % 4}`}>
          {getInitials(character.canonical_name)}
        </span>

        <span className="character-card-name">
          {character.canonical_name}
        </span>

        <span className="character-card-role">
          {character.role || 'Character'}
        </span>

        <span className="character-card-action">
          Explore profile <ArrowUpRight size={14} />
        </span>
      </motion.button>
    </BorderGlow>
  ))}

  {filteredCharacters.length === 0 && (
    <p className="character-no-results">
      No characters match your search.
    </p>
  )}
</div>

          </section>

          
{selectedCharacter && createPortal(
  <div
    className="character-modal-backdrop"
    onMouseDown={event => {
      if (event.target === event.currentTarget) {
        setSelectedCharacter(null);
      }
    }}
  >
    <motion.section
      className="character-modal"
      role="dialog"
      aria-modal="true"
      aria-labelledby="character-modal-title"
      initial={{ opacity: 0, scale: 0.96, y: 15 }}
      animate={{ opacity: 1, scale: 1, y: 0 }}
      transition={{ duration: 0.22 }}
    >
      <div className="character-detail-head">
        <div className="character-profile-avatar">
          {getInitials(selectedCharacter.canonical_name)}
        </div>

        <div className="character-profile-title">
          <span className="eyebrow">CHARACTER PROFILE</span>
          <h2 id="character-modal-title">
            {selectedCharacter.canonical_name}
          </h2>
          <span>{selectedCharacter.role || 'Character'}</span>
        </div>

        <button
          className="icon-btn character-clear"
          onClick={() => setSelectedCharacter(null)}
          aria-label="Close character profile"
        >
          <X size={18} />
        </button>
      </div>

      {selectedCharacter.summary && (
        <div className="character-section">
          <span className="eyebrow">THEIR STORY</span>
          <p>{formatCharacterValue(selectedCharacter.summary)}</p>
        </div>
      )}

      {[
        ['Personality', selectedCharacter.personality],
        ['Motivations', selectedCharacter.motivations],
        ['Beliefs', selectedCharacter.beliefs],
        ['Character arc', selectedCharacter.character_arc]
      ].filter(([, value]) => value).map(([heading, value]) => (
        <div className="character-section" key={heading}>
          <span className="eyebrow">{heading}</span>
          <p>{formatCharacterValue(value)}</p>
        </div>
      ))}

      {Array.isArray(selectedCharacter.aliases) &&
        selectedCharacter.aliases.length > 0 && (
          <div className="character-section">
            <span className="eyebrow">ALSO KNOWN AS</span>
            <div className="character-tags">
              {selectedCharacter.aliases.map((alias, index) => (
                <span key={`${alias}-${index}`}>{alias}</span>
              ))}
            </div>
          </div>
        )}

      <div className="character-section">
        <span className="eyebrow">STORY PRESENCE</span>
        <p>
          First appearance · Page {selectedCharacter.first_page || '—'}
          {' — '}
          Last appearance · Page {selectedCharacter.last_page || '—'}
        </p>
      </div>

      <div className="character-section">
        <span className="eyebrow">
          RELATIONSHIPS · {selectedRelationships.length}
        </span>

        {selectedRelationships.length > 0 ? (
          <div className="character-relationships">
            {selectedRelationships.map(relationship => (
              <article key={relationship.id}>
                <div>
                  <b>
                    {relationship.source_character_id === selectedCharacter.id
                      ? relationship.target_name
                      : relationship.source_name}
                  </b>
                  <span>{relationship.relationship_type}</span>
                </div>

                {relationship.description && (
                  <p>{formatCharacterValue(relationship.description)}</p>
                )}
              </article>
            ))}
          </div>
        ) : (
          <p>No recorded relationships for this character yet.</p>
        )}
      </div>

      <div className="character-section">
        <span className="eyebrow">
          BOOK EVIDENCE · {(selectedCharacter.evidence || []).length}
        </span>

        {(selectedCharacter.evidence || []).length > 0 ? (
          <div className="character-evidence-list">
            {selectedCharacter.evidence.map(item => (
              <article key={item.id}>
                <small>
                  PAGE {item.page_start || '?'}
                  {item.page_end && item.page_end !== item.page_start
                    ? `–${item.page_end}`
                    : ''}
                </small>
                <p>{formatCharacterValue(item.evidence_text)}</p>
              </article>
            ))}
          </div>
        ) : (
          <p>No supporting passages are available yet.</p>
        )}
      </div>
    </motion.section>
  </div>,
  document.body
)}

        </div>
      )}
    </div>
  );
}





function VoicePage({ book }) {
  const [listening, setListening] = useState(false);
  const [processing, setProcessing] = useState(false);
  const [speaking, setSpeaking] = useState(false);
  const litoRef = useContext(LitoContext);

  useEffect(() => {
    if (listening) {
      litoRef.current?.setMood('loading');
    } else if (processing) {
      litoRef.current?.setMood('think');
    } else if (speaking) {
      litoRef.current?.setMood('speaking');
    } else {
      litoRef.current?.setMood('idle');
  }
  }, [listening, processing, speaking, litoRef]);

  const [transcript, setTranscript] = useState('');
  const [answer, setAnswer] = useState('');
  const [error, setError] = useState('');

  const [language, setLanguage] = useState(() =>
  localStorage.getItem(`litrova_voice_language_${getUser()?.id || 'unknown'}_${book?.id}`) || 'en-IN'
  );
  const [voiceGender, setVoiceGender] = useState(
  () => localStorage.getItem('litrova_voice_gender') || 'female');
  const [voiceOutput, setVoiceOutput] = useState(true);
  const [conversationId, setConversationId] = useState(null);

  const [messages, setMessages] = useState([]);
  const [loadingHistory, setLoadingHistory] = useState(true);

  const userId = getUser()?.id;

  const conversationStorageKey =
  `litrova_voice_conversation_${userId || 'unknown'}_${book?.id}`;

  const languageStorageKey =
  `litrova_voice_language_${userId || 'unknown'}_${book?.id}`;

  useEffect(() => {
  let active = true;

  async function restoreConversation() {
    setLoadingHistory(true);

    try {
      const savedLanguage = localStorage.getItem(languageStorageKey);
      if (savedLanguage) setLanguage(savedLanguage);
      const savedId = localStorage.getItem(conversationStorageKey);

      if (!savedId) {
        if (active) {
          setConversationId(null);
          setMessages([]);
          setTranscript('');
          setAnswer('');
        }
        return;
      }

      const data = await api(`/chat/conversations/${savedId}`);

      if (!active) return;

      setConversationId(data.conversation.id);
      setMessages(data.messages || []);
      setTranscript(data.messages?.filter(m => m.role === 'user').at(-1)?.content || '');
      setAnswer(
  data.messages?.filter(m => m.role === 'assistant').at(-1)?.content || ''
      );

    } catch (error) {
      console.error('Could not restore voice conversation:', error);

      localStorage.removeItem(conversationStorageKey);

      if (active) {
        setConversationId(null);
        setMessages([]);
        setTranscript('');
        setAnswer('');
      }

    } finally {
      if (active) setLoadingHistory(false);
    }
  }

  restoreConversation();

  return () => {
    active = false;
  };
}, [conversationStorageKey]);

  const recognitionRef = useRef(null);
  const finalTranscriptRef = useRef('');
  const speechSessionRef = useRef(0);

  useEffect(() => {
    return () => {
      recognitionRef.current?.abort();
      window.speechSynthesis?.cancel();
    };
  }, []);

  
  useEffect(() => {
  localStorage.setItem('litrova_voice_gender', voiceGender);
  }, [voiceGender]);

function cleanTextForSpeech(text) {
  return String(text || '')
    // Remove source citations
    .replace(/\[\s*source\s*\d+\s*\]/gi, '')
    .replace(/\[\s*\d+\s*\]/g, '')

    // Remove Markdown formatting
    .replace(/\*\*/g, '')
    .replace(/\*/g, '')
    .replace(/^#{1,6}\s*/gm, '')
    .replace(/`{1,3}/g, '')
    .replace(/^\s*[-•]\s+/gm, '')

    // Normalize whitespace
    .replace(/[ \t]{2,}/g, ' ')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

async function speakAnswer(text) {
  if (!voiceOutput || !('speechSynthesis' in window) || !text?.trim()) return;

  const synth = window.speechSynthesis;
  const session = ++speechSessionRef.current;

  synth.cancel();
  setSpeaking(false);
  setError('');

  const selectedVoice = findLitrovaVoice(
    await waitForLitrovaVoices(synth, language),
    language,
    voiceGender
  );

  if (session !== speechSessionRef.current) return;

  if (!selectedVoice) {
    console.error('Voice Studio voice unavailable:', {
      language,
      voiceGender,
      availableVoices: synth.getVoices().map(voice => ({
        name: voice.name,
        lang: voice.lang
      }))
    });
    setSpeaking(false);
    setError(`The selected ${voiceGender} voice for ${language} is unavailable in Edge.`);
    return;
  }

  const cleanedText = cleanTextForSpeech(text);
  if (!cleanedText) return;

  const words = cleanedText.replace(/\s+/g, ' ').trim().split(' ');
  const chunks = [];
  let currentChunk = '';

  for (const word of words) {
    const nextChunk = currentChunk ? `${currentChunk} ${word}` : word;
    if (nextChunk.length > 180 && currentChunk) {
      chunks.push(currentChunk);
      currentChunk = word;
    } else {
      currentChunk = nextChunk;
    }
  }
  if (currentChunk) chunks.push(currentChunk);

  let chunkIndex = 0;

  const speakNext = () => {
    if (session !== speechSessionRef.current) return;

    if (chunkIndex >= chunks.length) {
      setSpeaking(false);
      return;
    }

    const utterance = new SpeechSynthesisUtterance(chunks[chunkIndex]);
    utterance.voice = selectedVoice;
    utterance.lang = selectedVoice.lang || language;
    utterance.rate = 1;
    utterance.pitch = 1;

    utterance.onstart = () => {
      if (session === speechSessionRef.current) setSpeaking(true);
    };

    utterance.onend = () => {
      if (session !== speechSessionRef.current) return;
      chunkIndex += 1;
      speakNext();
    };

    utterance.onerror = event => {
      if (session !== speechSessionRef.current) return;
      if (event.error === 'interrupted' || event.error === 'canceled') return;
      console.error('Voice Studio speech error:', event.error);
      setSpeaking(false);
      setError(`Speech playback failed: ${event.error || 'unknown error'}`);
    };

    synth.speak(utterance);
  };

  window.setTimeout(() => {
    if (session !== speechSessionRef.current) return;
    synth.resume();
    speakNext();
  }, 180);
}


async function askBook(question) {
  const cleanQuestion = String(question || '').trim();

  if (!cleanQuestion || !book?.id) return;

  setProcessing(true);
  setError('');
  setAnswer('');

  try {
    const data = await api('/chat', {
      method: 'POST',
      body: JSON.stringify({
        bookId: book.id,
        question: cleanQuestion,
        conversationId,
        responseLanguage: language,
        voiceMode: true
      })
    });

    if (!data?.answer) {
      throw new Error('Litrova could not generate an answer. Please try again.');
    }

    const activeConversationId = data.conversationId;

if (!activeConversationId) {
  throw new Error('Conversation ID was not returned by the server.');
}

setConversationId(activeConversationId);

localStorage.setItem(
  conversationStorageKey,
  activeConversationId
);

setMessages(current => [
  ...current,
  {
    role: 'user',
    content: cleanQuestion
  },
  {
    role: 'assistant',
    content: data.answer
  }
]);

setAnswer(data.answer);


    if (voiceOutput) {
      speakAnswer(data.answer);
    }

  } catch (err) {
    console.error('Voice chat error:', err);
    setError(err.message || 'Something went wrong. Please try again.');
  } finally {
    setProcessing(false);
  }
}


  function handleLanguageChange(nextLanguage) {
    if (nextLanguage === language) return;

    // Changing language ends this conversation and starts a fresh one.
    recognitionRef.current?.abort();
    recognitionRef.current = null;
    speechSessionRef.current++;
    window.speechSynthesis?.cancel();

    localStorage.removeItem(conversationStorageKey);
    localStorage.setItem(languageStorageKey, nextLanguage);

    setLanguage(nextLanguage);
    setConversationId(null);
    setMessages([]);
    setTranscript('');
    setAnswer('');
    setError('');
    setListening(false);
    setProcessing(false);
    setSpeaking(false);
  }

  function startListening() {
    const SpeechRecognition =
      window.SpeechRecognition ||
      window.webkitSpeechRecognition;

    if (!SpeechRecognition) {
      setError(
        'Speech recognition is not supported in this browser. Please try Chrome or Edge.'
      );
      return;
    }

    speechSessionRef.current++;
    window.speechSynthesis?.cancel();
    setSpeaking(false);

    finalTranscriptRef.current = '';
    setTranscript('');
    setAnswer('');
    setError('');

    const recognition = new SpeechRecognition();

    recognition.lang = language;
    recognition.continuous = false;
    recognition.interimResults = true;

    recognition.onstart = () => {
      setListening(true);
    };

    recognition.onresult = (event) => {
      let interim = '';

      for (let i = event.resultIndex; i < event.results.length; i++) {
        const result = event.results[i];
        const text = result[0].transcript;

        if (result.isFinal) {
          finalTranscriptRef.current += text + ' ';
        } else {
          interim += text;
        }
      }

      setTranscript(
        (finalTranscriptRef.current + interim).trim()
      );
    };

    recognition.onerror = (event) => {
      setListening(false);

      if (event.error !== 'no-speech') {
        setError(`Microphone error: ${event.error}`);
      }
    };

    recognition.onend = () => {
      setListening(false);
      recognitionRef.current = null;

      const question = finalTranscriptRef.current.trim();

      if (question) {
        setTranscript(question);
        askBook(question);
      }
    };

    recognitionRef.current = recognition;

    try {
      recognition.start();
    } catch (err) {
      setListening(false);
      setError('Could not start microphone. Please try again.');
    }
  }

  function stopListening() {
    recognitionRef.current?.stop();
  }

  function toggleListening() {
    if (listening) {
      stopListening();
    } else if (!processing) {
      startListening();
    }
  }

  function replayAnswer() {
    if (answer) speakAnswer(answer);
  }

  function stopSpeech() {
  // Invalidate the current speech session
  speechSessionRef.current++;

  // Stop ongoing speech immediately
  window.speechSynthesis?.cancel();

  setSpeaking(false);
}

  return (
    <div className="voice-studio">

      <span className="eyebrow">
        VOICE STUDIO · {book.title.toUpperCase()}
      </span>

      <div className={`voice-orb ${
        listening
          ? 'is-listening'
          : processing
          ? 'is-thinking'
          : speaking
          ? 'is-speaking'
          : ''
      }`}>
        <div className="orb-ring ring-one" />
        <div className="orb-ring ring-two" />

        <span>
          <AudioLines size={35} />
        </span>
      </div>

      <h1>
        Let the book<br />
        <em>speak to you.</em>
      </h1>

      <p>
        Ask a question out loud and listen to a
        book-grounded explanation.
      </p>

      <button
        className={`voice-button ${listening ? 'listening' : ''}`}
        onClick={toggleListening}
        disabled={processing || loadingHistory}
      >
        <Mic2 size={19} />

        {processing
          ? 'Thinking...'
          : listening
          ? 'Stop listening'
          : 'Start speaking'}
      </button>

      <small>
        {processing
          ? 'Litrova is thinking about your question...'
          : listening
          ? 'Listening... Speak your question.'
          : speaking
          ? 'Litrova is speaking...'
          : 'Tap the microphone and ask your book a question.'}
      </small>

      

      {loadingHistory && (
        <div className="voice-transcript">
          <span>CONVERSATION</span>
          <p>Restoring your conversation...</p>
        </div>
      )}

      {!loadingHistory && messages.length > 0 && (
        <div className="voice-conversation-history">
          {messages.map((message, index) => {
            const isAssistant = message.role === 'assistant';
            const isLatestAssistant =
              isAssistant &&
              !messages.slice(index + 1).some(item => item.role === 'assistant');

            return isAssistant ? (
              <div className="voice-answer" key={`${message.role}-${index}`}>
                <span>LITROVA'S ANSWER</span>
                <p>{message.content}</p>

                {isLatestAssistant && (
                  <div className="voice-answer-actions">
                    <button type="button" onClick={replayAnswer}>
                      <Headphones size={15} />
                      Listen again
                    </button>

                    <button
                      type="button"
                      onClick={stopSpeech}
                      disabled={!speaking}
                    >
                      <Square size={15} />
                      Stop speech
                    </button>
                  </div>
                )}
              </div>
            ) : (
              <div className="voice-transcript" key={`${message.role}-${index}`}>
                <span>YOU SAID</span>
                <p>{message.content}</p>
              </div>
            );
          })}
        </div>
      )}

      {error && (
        <div className="voice-error">
          {error}
        </div>
      )}

      <div className="voice-settings">

  <span>
    <Headphones size={16} />
    Mic Input
  </span>

  <button
    type="button"
    onClick={() => {
      setVoiceOutput(value => !value);
      window.speechSynthesis?.cancel();
      setSpeaking(false);
    }}
  >
    {voiceOutput ? 'Enabled' : 'Disabled'}
  </button>

  <span>
    <SlidersHorizontal size={16} />
    Language
  </span>

  <select
    value={language}
    onChange={event => handleLanguageChange(event.target.value)}
    disabled={loadingHistory || processing || listening}
  >
    <option value="en-IN">English</option>
    <option value="hi-IN">Hindi</option>
    <option value="mr-IN">Marathi</option>
  </select>

</div>
    </div>
  );
}




function WorkspacePage({ books }) {
  let storedNotes = [];
  let storedBookmarks = [];
  try { storedNotes = JSON.parse(localStorage.getItem('litrova_notes') || '[]'); } catch { /* ignore malformed local data */ }
  try { storedBookmarks = JSON.parse(localStorage.getItem('litrova_bookmarks') || '[]'); } catch { /* ignore malformed local data */ }
  const [notes, setNotes] = useState(storedNotes);
  const [bookmarks] = useState(storedBookmarks);
  const [tab, setTab] = useState('notes');
  const bookMap = new Map(books.map(book => [String(book.id), book]));

  useEffect(() => {
    function refreshNotes() {
      try { setNotes(JSON.parse(localStorage.getItem('litrova_notes') || '[]')); } catch { setNotes([]); }
    }
    window.addEventListener('storage', refreshNotes);
    window.addEventListener('litrova-notes-updated', refreshNotes);
    return () => {
      window.removeEventListener('storage', refreshNotes);
      window.removeEventListener('litrova-notes-updated', refreshNotes);
    };
  }, []);

  return <div className="page-stack">
    <PageIntro eyebrow="YOUR KNOWLEDGE, KEPT" title={<>A space for <em>what stays.</em></>} description="Bring together the passages, thoughts and answers worth returning to."/>
    <div className="workspace-tabs">{[{k:'notes',t:'Notes',i:NotebookTabs},{k:'bookmarks',t:'Bookmarks',i:Bookmark},{k:'highlights',t:'Highlights',i:Highlighter},{k:'answers',t:'Saved answers',i:Sparkles}].map(item=><button className={tab===item.k?'active':''} key={item.k} onClick={()=>setTab(item.k)}><item.i size={16}/>{item.t}</button>)}</div>
    {tab === 'notes' ? notes.length ? <div className="saved-notes">{notes.map((item,index)=><article key={item.id || `${item.bookId}-${item.createdAt}-${index}`}>
      <span className="eyebrow">{item.bookTitle} · PAGE {item.page}</span>
      {item.selectedText && <blockquote className="saved-passage">{item.selectedText}</blockquote>}
      {item.note && <p>{item.note}</p>}
      <small>{new Date(item.createdAt).toLocaleDateString()}</small>
      {bookMap.has(String(item.bookId)) && <Link className="text-action" to={`/reader/${item.bookId}?page=${item.page}`}>Return to this page <ArrowUpRight size={14}/></Link>}
    </article>)}</div> : <EmptyState icon={NotebookTabs} title="Your notes will live here." text="Select a passage in Reader Studio, add a thought, and save it here."/> :
    tab === 'bookmarks' ? bookmarks.length ? <div className="saved-notes">{bookmarks.map((item,index)=><article className="saved-bookmark" key={`${item.bookId}-${item.page}-${index}`}><span className="eyebrow">{item.bookTitle} · PAGE {item.page}</span><p>Bookmarked page {item.page}</p>{bookMap.has(String(item.bookId)) && <Link className="text-action" to={`/reader/${item.bookId}?page=${item.page}`}>Open this page <ArrowUpRight size={14}/></Link>}</article>)}</div> : <EmptyState icon={Bookmark} title="No bookmarked pages yet." text="Bookmark a page in Reader Studio to find it here."/> :
    <EmptyState icon={tab==='highlights'?Highlighter:Sparkles} title="Nothing saved here yet." text="This collection will fill up as you explore and save useful ideas."/>}
  </div>;
}



function UserAvatar({ user, className = 'avatar' }) {
  const [src, setSrc] = useState(null);
  useEffect(() => {
    let active = true;
    let objectUrl = null;
    const avatarUrl = user?.avatarUrl;
    if (!avatarUrl) { setSrc(null); return; }
    if (/^https:\/\//i.test(avatarUrl)) { setSrc(avatarUrl); return; }
    fetchFile(avatarUrl).then(blob => {
      objectUrl = URL.createObjectURL(blob);
      if (active) setSrc(objectUrl);
    }).catch(() => { if (active) setSrc(null); });
    return () => { active = false; if (objectUrl) URL.revokeObjectURL(objectUrl); };
  }, [user?.avatarUrl]);
  return <span className={`${className} user-avatar`}>
    {src ? <img src={src} alt="" /> : (user?.name?.[0]?.toUpperCase() || 'L')}
  </span>;
}

function SettingsPage({ user, theme, setTheme, onUserUpdate, onLogout, notify }) {
  const [tab, setTab] = useState('profile');
  const [profile, setProfile] = useState({ name: user?.name || '', email: user?.email || '' });
  const [preferences, setPreferences] = useState({ fontSize: 'medium', readingTheme: 'light', defaultReadingMode: 'scroll' });
  const [voiceGender, setVoiceGender] = useState('female');
  const [authProvider, setAuthProvider] = useState(user?.authProvider || 'password');
  const [avatarType, setAvatarType] = useState(user?.avatarType || 'default');
  const [busy, setBusy] = useState(false);
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [avatarVersion, setAvatarVersion] = useState(0);

  useEffect(() => {
    let active = true;
    api('/profile').then(data => {
      if (!active) return;
      setProfile({ name: data.user.name || '', email: data.user.email || '' });
      setAuthProvider(data.user.authProvider || 'password');
      setAvatarType(data.user.avatarType || 'default');
      onUserUpdate({ ...user, ...data.user });
      setPreferences(data.preferences || { fontSize: 'medium', readingTheme: 'light', defaultReadingMode: 'scroll' });
      setVoiceGender(data.preferences?.voiceGender || 'female'); 
      localStorage.setItem('litrova_voice_gender', data.preferences?.voiceGender || 'female');
    }).catch(error => notify(error.message));
    return () => { active = false; };
  }, []);

  const currentUser = { ...user, ...profile, avatarType, avatarUrl: avatarType === 'google' ? user?.googlePhotoUrl || user?.avatarUrl : avatarType === 'custom' ? `/profile/avatar?v=${avatarVersion}` : null };

  async function saveProfile(e) {
    e.preventDefault(); setBusy(true);
    try {
      const data = await api('/profile', { method: 'PATCH', body: JSON.stringify(profile) });
      onUserUpdate({ ...user, ...data.user, avatarType, avatarUrl: currentUser.avatarUrl });
      notify(data.message || 'Profile updated.');
    } catch (error) { notify(error.message); }
    finally { setBusy(false); }
  }
  async function uploadAvatar(e) {
    const file = e.target.files?.[0]; if (!file) return;
    if (file.size > 2 * 1024 * 1024) { notify('Photo must be 2 MB or smaller.'); e.target.value = ''; return; }
    const formData = new FormData(); formData.append('file', file);
    setBusy(true);
    try {
      const data = await uploadFile('/profile/avatar', formData);
      setAvatarType(data.avatarType || 'custom'); setAvatarVersion(v => v + 1);
      onUserUpdate({ ...user, ...profile, avatarType: 'custom', avatarUrl: `/profile/avatar?v=${Date.now()}` });
      notify(data.message || 'Profile photo updated.');
    } catch (error) { notify(error.message); }
    finally { setBusy(false); e.target.value = ''; }
  }
  async function removeAvatar() {
    setBusy(true);
    try {
      const data = await api('/profile/avatar', { method: 'DELETE' });
      setAvatarType('default'); setAvatarVersion(v => v + 1);
      onUserUpdate({ ...user, ...profile, avatarType: 'default', avatarUrl: null });
      notify(data.message || 'Profile photo removed.');
    } catch (error) { notify(error.message); }
    finally { setBusy(false); }
  }
  async function savePreferences(e) {
  e.preventDefault();
  setBusy(true);

  try {
    const data = await api('/profile/preferences', {
      method: 'PUT',
      body: JSON.stringify({
        ...preferences,
        voiceGender
      })
    });

    setPreferences({
      fontSize: data.preferences.fontSize,
      readingTheme: data.preferences.readingTheme,
      defaultReadingMode: data.preferences.defaultReadingMode
    });

    setVoiceGender(data.preferences.voiceGender);
    localStorage.setItem('litrova_voice_gender', data.preferences.voiceGender);

    notify(data.message || 'Preferences saved.');
  } catch (error) {
    notify(error.message);
  } finally {
    setBusy(false);
  }
}
  const field = (label, value, onChange, props = {}) => <label className="settings-field">{label}<input value={value} onChange={e => onChange(e.target.value)} {...props}/></label>;

  return <div className="page-stack">
    <PageIntro eyebrow="YOUR ACCOUNT" title={<>Make this space<br/><em>your own.</em></>} description="Manage your profile and reading preferences."/>
    <div className="settings-layout">
      <nav>{[{k:'profile',t:'Profile',i:UserRound},{k:'appearance',t:'Appearance',i:Sun},{k:'preferences',t:'Preferences',i:SlidersHorizontal},{k:'account',t:'Account',i:Settings}].map(x=><button className={tab===x.k?'active':''} key={x.k} onClick={()=>setTab(x.k)}><x.i size={17}/>{x.t}</button>)}</nav>
      <section className="settings-panel">
        <span className="eyebrow">{tab.toUpperCase()}</span>
        {tab === 'profile' && <>
          <h2>Profile details</h2>
          <div className="settings-avatar-row">
            <UserAvatar user={currentUser} className="avatar settings-avatar"/>
            <div><b>{profile.name || 'Reader'}</b><small>{authProvider === 'google' ? 'Google account photo' : avatarType === 'custom' ? 'Your profile photo' : 'No profile photo added'}</small></div>
            {authProvider !== 'google' && <div className="avatar-actions">
              <label className="button-outline upload-avatar-button">{busy ? 'Please wait…' : 'Upload photo'}<input type="file" accept="image/jpeg,image/png,image/webp" onChange={uploadAvatar} disabled={busy}/></label>
              {avatarType === 'custom' && <button className="text-action" type="button" onClick={removeAvatar} disabled={busy}>Remove</button>}
            </div>}
          </div>
          {authProvider === 'google' && <p className="settings-hint">Your Google profile photo is managed by Google and cannot be changed here.</p>}
          <form className="settings-form" onSubmit={saveProfile}>
            {field('Full name', profile.name, value => setProfile(p => ({...p, name:value})), { required:true, minLength:2, maxLength:80 })}
            {field('Email address', profile.email, value => setProfile(p => ({...p, email:value})), { required:true, type:'email', maxLength:254 })}
            <button className="button-solid" disabled={busy}>Save profile changes</button>
          </form>
        </>}
        {tab === 'appearance' && <>
          <h2>Appearance</h2><p>Choose the reading environment that feels right.</p>
          <div className="theme-options"><button className={theme==='light'?'selected':''} onClick={()=>setTheme('light')}><Sun size={19}/> Warm light</button><button className={theme==='dark'?'selected':''} onClick={()=>setTheme('dark')}><Moon size={19}/> Dark mode</button></div>
        </>}
        {tab === 'preferences' && <>
          <h2>Reading preferences</h2><p>Set the defaults for your reading experience.</p>
          <form className="settings-form" onSubmit={savePreferences}>
            <label className="settings-field">Reading text size<select value={preferences.fontSize} onChange={e=>setPreferences(p=>({...p,fontSize:e.target.value}))}><option value="small">Small</option><option value="medium">Medium</option><option value="large">Large</option></select></label>
            <label className="settings-field">Reading theme<select value={preferences.readingTheme} onChange={e=>setPreferences(p=>({...p,readingTheme:e.target.value}))}><option value="light">Light</option><option value="sepia">Sepia</option><option value="dark">Dark</option></select></label>
            <label className="settings-field">Default reading mode<select value={preferences.defaultReadingMode} onChange={e=>setPreferences(p=>({...p,defaultReadingMode:e.target.value}))}><option value="scroll">Continuous scroll</option><option value="paged">Paged reading</option></select></label>
            <label className="settings-field">
  Preferred voice

  <select value={voiceGender}onChange={e => setVoiceGender(e.target.value)}><option value="female">Female voice</option><option value="male">Male voice</option></select></label>
            <button className="button-solid" disabled={busy}>Save preferences</button>
          </form>
        </>}
        {tab === 'account' && <>
          <h2>Security & account</h2>
          {authProvider === 'google' ? <div className="notice-line"><AlertCircle size={16}/> This account uses Google sign-in. Password changes are managed by Google.</div> :
            <form className="settings-form" onSubmit={changePassword}>
              {field('Current password', currentPassword, setCurrentPassword, {type:'password', required:true, autoComplete:'current-password'})}
              {field('New password', newPassword, setNewPassword, {type:'password', required:true, minLength:8, maxLength:128, autoComplete:'new-password'})}
              <button className="button-solid" disabled={busy}>Change password</button>
            </form>}
          <div className="settings-account-actions"><button className="button-outline" onClick={onLogout}><LogOut size={15}/> Sign out</button></div>
        </>}
      </section>
    </div>
  </div>;
}



function PlaceholderPage({ icon:Icon, title, description }) { return <EmptyState icon={Icon} title={title} text={description}/>; }







export default App;