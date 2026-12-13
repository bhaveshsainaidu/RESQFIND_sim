/* Main.jsx - RESQFIND Application Entry Point */
import { createRoot } from "react-dom/client"
import { Provider } from "react-redux"
import { store } from "./store"
import App from "./App"
import "./index.css"

// Create React root
const root = createRoot(document.getElementById("root"))

// Render application
root.render(
  <Provider store={store}>
    <App />
  </Provider>
)