import { useEffect, useMemo, useState } from "react";
import { api } from "./utils/api";

const bookDefault = {
  title: "",
  author: "",
  genre: "",
  year: "",
  isbn: "",
  description: ""
};

const mediaDefault = {
  type: "movie",
  title: "",
  creator: "",
  release_date: "",
  genre: "",
  status: "wishlist",
  visibility: "private",
  rating: "",
  notes: ""
};

function App() {
  const [token, setToken] = useState(localStorage.getItem("mini_token") || "");
  const [user, setUser] = useState(() => {
    const raw = localStorage.getItem("mini_user");
    return raw ? JSON.parse(raw) : null;
  });
  const [authMode, setAuthMode] = useState("login");
  const [authForm, setAuthForm] = useState({ name: "", email: "", password: "" });
  const [active, setActive] = useState("library");
  const [message, setMessage] = useState("");

  const [books, setBooks] = useState([]);
  const [bookForm, setBookForm] = useState(bookDefault);
  const [bookSearch, setBookSearch] = useState("");
  const [bookStatusFilter, setBookStatusFilter] = useState("");
  const [editingBookId, setEditingBookId] = useState(null);
  const [bookAi, setBookAi] = useState(null);

  const [media, setMedia] = useState([]);
  const [mediaForm, setMediaForm] = useState(mediaDefault);
  const [mediaSearch, setMediaSearch] = useState("");
  const [mediaStatusFilter, setMediaStatusFilter] = useState("");
  const [editingMediaId, setEditingMediaId] = useState(null);
  const [mediaAi, setMediaAi] = useState(null);
  const [sharedWithMe, setSharedWithMe] = useState([]);
  const [shares, setShares] = useState([]);
  const [shareEmail, setShareEmail] = useState("");

  const isAdmin = user?.role === "admin";

  useEffect(() => {
    if (!token) return;
    api
      .me(token)
      .then((profile) => {
        const cleanUser = { id: profile.id, name: profile.name, email: profile.email, role: profile.role };
        setUser(cleanUser);
        localStorage.setItem("mini_user", JSON.stringify(cleanUser));
      })
      .catch(() => {
        logout();
      });
  }, [token]);

  useEffect(() => {
    if (!token) return;
    refreshBooks();
    refreshMedia();
    refreshShares();
  }, [token]);

  async function refreshBooks() {
    const data = await api.listBooks(token, { q: bookSearch, status: bookStatusFilter });
    setBooks(data);
  }

  async function refreshMedia() {
    const own = await api.listMedia(token, { q: mediaSearch, status: mediaStatusFilter });
    const shared = await api.sharedWithMe(token);
    setMedia(own);
    setSharedWithMe(shared);
  }

  async function refreshShares() {
    const data = await api.listShares(token);
    setShares(data);
  }

  function logout() {
    localStorage.removeItem("mini_token");
    localStorage.removeItem("mini_user");
    setToken("");
    setUser(null);
    setBooks([]);
    setMedia([]);
  }

  async function submitAuth(event) {
    event.preventDefault();
    setMessage("");
    try {
      const payload =
        authMode === "register"
          ? { name: authForm.name, email: authForm.email, password: authForm.password }
          : { email: authForm.email, password: authForm.password };
      const data = authMode === "register" ? await api.register(payload) : await api.login(payload);
      setToken(data.token);
      setUser(data.user);
      localStorage.setItem("mini_token", data.token);
      localStorage.setItem("mini_user", JSON.stringify(data.user));
      setAuthForm({ name: "", email: "", password: "" });
    } catch (error) {
      setMessage(error.message);
    }
  }

  async function submitSso() {
    setMessage("");
    try {
      const data = await api.sso({
        email: authForm.email,
        name: authForm.name || authForm.email.split("@")[0] || "sso-user",
        provider: "aspire-sso"
      });
      setToken(data.token);
      setUser(data.user);
      localStorage.setItem("mini_token", data.token);
      localStorage.setItem("mini_user", JSON.stringify(data.user));
    } catch (error) {
      setMessage(error.message);
    }
  }

  async function saveBook(event) {
    event.preventDefault();
    setMessage("");
    try {
      const payload = {
        ...bookForm,
        year: bookForm.year ? Number(bookForm.year) : null
      };
      if (editingBookId) {
        const current = books.find((item) => item.id === editingBookId);
        await api.updateBook(token, editingBookId, { ...payload, status: current?.status || "available" });
      } else {
        await api.createBook(token, payload);
      }
      setBookForm(bookDefault);
      setEditingBookId(null);
      setBookAi(null);
      await refreshBooks();
    } catch (error) {
      setMessage(error.message);
    }
  }

  async function saveMedia(event) {
    event.preventDefault();
    setMessage("");
    try {
      const payload = {
        ...mediaForm,
        rating: mediaForm.rating ? Number(mediaForm.rating) : null
      };
      if (editingMediaId) {
        await api.updateMedia(token, editingMediaId, payload);
      } else {
        await api.createMedia(token, payload);
      }
      setMediaForm(mediaDefault);
      setEditingMediaId(null);
      await refreshMedia();
    } catch (error) {
      setMessage(error.message);
    }
  }

  async function runBookAi(id) {
    setMessage("");
    try {
      const data = await api.bookRecommendations(token, id);
      setBookAi(data);
    } catch (error) {
      setMessage(error.message);
    }
  }

  async function runMediaAi() {
    setMessage("");
    try {
      const data = await api.mediaInsights(token);
      setMediaAi(data);
    } catch (error) {
      setMessage(error.message);
    }
  }

  async function submitShare(event) {
    event.preventDefault();
    setMessage("");
    try {
      await api.addShare(token, shareEmail);
      setShareEmail("");
      await refreshShares();
    } catch (error) {
      setMessage(error.message);
    }
  }

  const mediaSummary = useMemo(() => {
    const counts = media.reduce((acc, item) => {
      acc[item.status] = (acc[item.status] || 0) + 1;
      return acc;
    }, {});
    return `Owned ${counts.owned || 0} | Wishlist ${counts.wishlist || 0} | In Progress ${
      counts.currently_using || 0
    } | Completed ${counts.completed || 0}`;
  }, [media]);

  if (!token) {
    return (
      <main className="auth-layout">
        <section className="card auth-card auth-surface">
          <h1>AI Assessment Suite</h1>
          <p className="lede">Library + Media Tracker in one modern workspace.</p>
          <p className="lede">Get AI insights and recommendations across both modules.</p>
          <form onSubmit={submitAuth}>
            {authMode === "register" && (
              <label>
                Name
                <input
                  value={authForm.name}
                  onChange={(event) => setAuthForm((prev) => ({ ...prev, name: event.target.value }))}
                  required
                />
              </label>
            )}
            <label>
              Email
              <input
                type="email"
                value={authForm.email}
                onChange={(event) => setAuthForm((prev) => ({ ...prev, email: event.target.value }))}
                required
              />
            </label>
            <label>
              Password
              <input
                type="password"
                value={authForm.password}
                onChange={(event) => setAuthForm((prev) => ({ ...prev, password: event.target.value }))}
                required
              />
            </label>
            <div className="auth-actions">
              <button type="submit" className="auth-primary">
                {authMode === "register" ? "Create Account" : "Login"}
              </button>
              <button type="button" className="auth-sso" onClick={submitSso}>
                Continue with SSO (Demo)
              </button>
            </div>
          </form>
          <button
            className="ghost auth-toggle"
            onClick={() => setAuthMode(authMode === "register" ? "login" : "register")}
          >
            {authMode === "register" ? "Have an account? Login" : "Need an account? Register"}
          </button>
          {message && <p className="error">{message}</p>}
        </section>
      </main>
    );
  }

  return (
    <main className={`app-layout theme-${active}`}>
      <header className="topbar card">
        <div>
          <h1>AI Assessment Suite</h1>
          <p>
            Signed in as <strong>{user?.name}</strong> ({user?.email}) role: <strong>{user?.role}</strong>
          </p>
        </div>
        <div className="row">
          <button className={active === "library" ? "active" : ""} onClick={() => setActive("library")}>
            Version 1: Library
          </button>
          <button className={active === "media" ? "active" : ""} onClick={() => setActive("media")}>
            Version 2: Media Tracker
          </button>
          <button className="ghost" onClick={logout}>
            Logout
          </button>
        </div>
      </header>

      {message && <p className="error card">{message}</p>}

      {active === "library" ? (
        <section className="grid module-grid">
          <article className="card">
            <h2>Book Management</h2>
            <form onSubmit={saveBook}>
              <label>
                Title
                <input
                  value={bookForm.title}
                  onChange={(event) => setBookForm((prev) => ({ ...prev, title: event.target.value }))}
                  required
                />
              </label>
              <label>
                Author
                <input
                  value={bookForm.author}
                  onChange={(event) => setBookForm((prev) => ({ ...prev, author: event.target.value }))}
                  required
                />
              </label>
              <label>
                Genre
                <input
                  value={bookForm.genre}
                  onChange={(event) => setBookForm((prev) => ({ ...prev, genre: event.target.value }))}
                />
              </label>
              <label>
                Year
                <input
                  type="number"
                  value={bookForm.year}
                  onChange={(event) => setBookForm((prev) => ({ ...prev, year: event.target.value }))}
                />
              </label>
              <label>
                ISBN
                <input
                  value={bookForm.isbn}
                  onChange={(event) => setBookForm((prev) => ({ ...prev, isbn: event.target.value }))}
                />
              </label>
              <label>
                Description
                <textarea
                  value={bookForm.description}
                  onChange={(event) => setBookForm((prev) => ({ ...prev, description: event.target.value }))}
                />
              </label>
              <div className="row">
                <button type="submit">{editingBookId ? "Update Book" : "Add Book"}</button>
                {editingBookId && (
                  <button
                    type="button"
                    className="ghost"
                    onClick={() => {
                      setEditingBookId(null);
                      setBookForm(bookDefault);
                    }}
                  >
                    Cancel
                  </button>
                )}
              </div>
            </form>
          </article>

          <article className="card">
            <h2>Search + Check In/Out</h2>
            <div className="row">
              <input
                placeholder="Search title, author, genre, isbn"
                value={bookSearch}
                onChange={(event) => setBookSearch(event.target.value)}
              />
              <select value={bookStatusFilter} onChange={(event) => setBookStatusFilter(event.target.value)}>
                <option value="">All</option>
                <option value="available">Available</option>
                <option value="borrowed">Borrowed</option>
              </select>
              <button onClick={refreshBooks}>Search</button>
            </div>
            <ul className="stack">
              {books.length === 0 && <li className="empty-state">No books yet. Add your first book.</li>}
              {books.map((book) => (
                <li key={book.id} className="list-item">
                  <div>
                    <strong>{book.title}</strong> by {book.author}
                    <p>
                      {book.genre || "No genre"} | {book.year || "n/a"} | {book.status}
                    </p>
                    {isAdmin && <small>Owner: {book.owner_email}</small>}
                  </div>
                  <div className="row wrap">
                    <button
                      className="ghost"
                      onClick={() =>
                        api
                          .updateBookStatus(token, book.id, book.status === "available" ? "borrowed" : "available")
                          .then(refreshBooks)
                          .catch((error) => setMessage(error.message))
                      }
                    >
                      {book.status === "available" ? "Check Out" : "Check In"}
                    </button>
                    <button
                      className="ghost"
                      onClick={() => {
                        setEditingBookId(book.id);
                        setBookForm({
                          title: book.title,
                          author: book.author,
                          genre: book.genre || "",
                          year: book.year || "",
                          isbn: book.isbn || "",
                          description: book.description || ""
                        });
                      }}
                    >
                      Edit
                    </button>
                    <button className="ghost" onClick={() => runBookAi(book.id)}>
                      AI Suggest
                    </button>
                    <button
                      className="danger"
                      onClick={() => api.deleteBook(token, book.id).then(refreshBooks).catch((error) => setMessage(error.message))}
                    >
                      Delete
                    </button>
                  </div>
                </li>
              ))}
            </ul>
          </article>

          <article className="card">
            <h2>AI Recommendations</h2>
            {bookAi ? (
              <>
                <p>{bookAi.reasoning}</p>
                <ul className="stack">
                  {bookAi.suggestions.map((item) => (
                    <li key={item.id} className="list-item">
                      <div>
                        <strong>{item.title}</strong> by {item.author}
                        <p>{item.genre || "No genre"}</p>
                      </div>
                    </li>
                  ))}
                </ul>
              </>
            ) : (
              <p>Select any book and click AI Suggest.</p>
            )}
          </article>
        </section>
      ) : (
        <section className="grid module-grid">
          <article className="card">
            <h2>Media Management</h2>
            <form onSubmit={saveMedia}>
              <label>
                Type
                <select
                  value={mediaForm.type}
                  onChange={(event) => setMediaForm((prev) => ({ ...prev, type: event.target.value }))}
                >
                  <option value="movie">Movie</option>
                  <option value="music">Music</option>
                  <option value="game">Game</option>
                </select>
              </label>
              <label>
                Title
                <input
                  value={mediaForm.title}
                  onChange={(event) => setMediaForm((prev) => ({ ...prev, title: event.target.value }))}
                  required
                />
              </label>
              <label>
                Creator
                <input
                  value={mediaForm.creator}
                  onChange={(event) => setMediaForm((prev) => ({ ...prev, creator: event.target.value }))}
                  required
                />
              </label>
              <label>
                Release Date
                <input
                  type="date"
                  value={mediaForm.release_date}
                  onChange={(event) => setMediaForm((prev) => ({ ...prev, release_date: event.target.value }))}
                />
              </label>
              <label>
                Genre
                <input
                  value={mediaForm.genre}
                  onChange={(event) => setMediaForm((prev) => ({ ...prev, genre: event.target.value }))}
                />
              </label>
              <label>
                Status
                <select
                  value={mediaForm.status}
                  onChange={(event) => setMediaForm((prev) => ({ ...prev, status: event.target.value }))}
                >
                  <option value="owned">Owned</option>
                  <option value="wishlist">Wishlist</option>
                  <option value="currently_using">Currently Using</option>
                  <option value="completed">Completed</option>
                </select>
              </label>
              <label>
                Visibility
                <select
                  value={mediaForm.visibility}
                  onChange={(event) => setMediaForm((prev) => ({ ...prev, visibility: event.target.value }))}
                >
                  <option value="private">Private</option>
                  <option value="shared">Shared with invited users</option>
                  <option value="public">Public to all shared viewers</option>
                </select>
              </label>
              <label>
                Rating (1-5)
                <input
                  type="number"
                  min="1"
                  max="5"
                  value={mediaForm.rating}
                  onChange={(event) => setMediaForm((prev) => ({ ...prev, rating: event.target.value }))}
                />
              </label>
              <label>
                Notes
                <textarea
                  value={mediaForm.notes}
                  onChange={(event) => setMediaForm((prev) => ({ ...prev, notes: event.target.value }))}
                />
              </label>
              <div className="row">
                <button type="submit">{editingMediaId ? "Update Media" : "Add Media"}</button>
                {editingMediaId && (
                  <button
                    type="button"
                    className="ghost"
                    onClick={() => {
                      setEditingMediaId(null);
                      setMediaForm(mediaDefault);
                    }}
                  >
                    Cancel
                  </button>
                )}
              </div>
            </form>
          </article>

          <article className="card">
            <h2>Status + Search</h2>
            <p className="summary">{mediaSummary}</p>
            <div className="row">
              <input
                placeholder="Search title, creator, genre"
                value={mediaSearch}
                onChange={(event) => setMediaSearch(event.target.value)}
              />
              <select value={mediaStatusFilter} onChange={(event) => setMediaStatusFilter(event.target.value)}>
                <option value="">All</option>
                <option value="owned">Owned</option>
                <option value="wishlist">Wishlist</option>
                <option value="currently_using">Currently Using</option>
                <option value="completed">Completed</option>
              </select>
              <button onClick={refreshMedia}>Search</button>
            </div>
            <ul className="stack">
              {media.length === 0 && <li className="empty-state">No media yet. Add your first item.</li>}
              {media.map((item) => (
                <li key={item.id} className="list-item">
                  <div>
                    <strong>{item.title}</strong> ({item.type}) by {item.creator}
                    <p>
                      {item.genre || "No genre"} | {item.status} | visibility: {item.visibility}
                    </p>
                  </div>
                  <div className="row wrap">
                    <select
                      value={item.status}
                      onChange={(event) =>
                        api.updateMediaStatus(token, item.id, event.target.value).then(refreshMedia).catch((error) => setMessage(error.message))
                      }
                    >
                      <option value="owned">Owned</option>
                      <option value="wishlist">Wishlist</option>
                      <option value="currently_using">Currently Using</option>
                      <option value="completed">Completed</option>
                    </select>
                    <button
                      className="ghost"
                      onClick={() => {
                        setEditingMediaId(item.id);
                        setMediaForm({
                          type: item.type,
                          title: item.title,
                          creator: item.creator,
                          release_date: item.release_date || "",
                          genre: item.genre || "",
                          status: item.status,
                          visibility: item.visibility,
                          rating: item.rating || "",
                          notes: item.notes || ""
                        });
                      }}
                    >
                      Edit
                    </button>
                    <button
                      className="danger"
                      onClick={() => api.deleteMedia(token, item.id).then(refreshMedia).catch((error) => setMessage(error.message))}
                    >
                      Delete
                    </button>
                  </div>
                </li>
              ))}
            </ul>
          </article>

          <article className="card">
            <h2>Profiles + Sharing + AI</h2>
            <form onSubmit={submitShare}>
              <label>
                Share your collection with (email)
                <input value={shareEmail} onChange={(event) => setShareEmail(event.target.value)} required />
              </label>
              <button type="submit">Share Profile</button>
            </form>
            <h3>Users you shared with</h3>
            <ul className="stack">
              {shares.length === 0 && <li className="empty-state">No shares yet.</li>}
              {shares.map((share) => (
                <li key={share.id} className="list-item">
                  <div>
                    {share.name} ({share.email})
                  </div>
                  <button
                    className="ghost"
                    onClick={() => api.removeShare(token, share.id).then(refreshShares).catch((error) => setMessage(error.message))}
                  >
                    Remove
                  </button>
                </li>
              ))}
            </ul>
            <h3>Shared with you</h3>
            <ul className="stack">
              {sharedWithMe.length === 0 && <li className="empty-state">Nothing shared with you yet.</li>}
              {sharedWithMe.map((item) => (
                <li key={`${item.id}-${item.owner_email}`} className="list-item">
                  <div>
                    <strong>{item.title}</strong> by {item.creator} ({item.type})
                    <p>
                      Owner: {item.owner_name} ({item.owner_email})
                    </p>
                  </div>
                </li>
              ))}
            </ul>
            <button onClick={runMediaAi}>Run AI Insights</button>
            {mediaAi && (
              <div className="ai-panel">
                <p>
                  Status counts: {Object.entries(mediaAi.counts.status || {})
                    .map(([key, value]) => `${key}=${value}`)
                    .join(", ")}
                </p>
                <ul>
                  {mediaAi.suggestions.map((tip, index) => (
                    <li key={`${tip}-${index}`}>{tip}</li>
                  ))}
                </ul>
              </div>
            )}
          </article>
        </section>
      )}
    </main>
  );
}

export default App;
