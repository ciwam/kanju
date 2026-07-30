import { createContext, useContext, useState, useCallback, useEffect } from "react";
import { setOnErrorCallback } from "../api";
import ErrorPage from "./ErrorPage";

const ErrorContext = createContext(null);

export function useError() {
  return useContext(ErrorContext);
}

export function ErrorProvider({ children }) {
  const [serverError, setServerError] = useState(false);

  const triggerError = useCallback(() => {
    setServerError(true);
  }, []);

  const clearError = useCallback(() => {
    setServerError(false);
  }, []);

  const retry = useCallback(() => {
    setServerError(false);
    window.location.reload();
  }, []);

  useEffect(() => {
    setOnErrorCallback(triggerError);
    return () => setOnErrorCallback(null);
  }, [triggerError]);

  if (serverError) {
    return <ErrorPage onRetry={retry} />;
  }

  return (
    <ErrorContext.Provider value={{ triggerError, clearError }}>{children}</ErrorContext.Provider>
  );
}
