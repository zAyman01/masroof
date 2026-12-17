"use client";

import { useEffect, type ReactNode } from "react";
import { Provider } from "react-redux";
import { usePathname } from "next/navigation";
import { store, setLang, useAppDispatch } from "@/store";
import { useProfileQuery } from "@/store/api";
import { readLangCookie, writeLangCookie } from "@/lib/lang-client";
import { isPublicPath } from "@/lib/public-paths";

/**
 * Keeps the active language in step with the cookie and, once the profile arrives, with the
 * signed-in user's own language.
 */
function LangSync() {
  const dispatch = useAppDispatch();
  const pathname = usePathname();
  // On a public page the cookie decides the language, so the profile is never read there. An
  // anonymous visitor used to pay for a request that answered 401.
  const isPublic = isPublicPath(pathname);
  const { data } = useProfileQuery(undefined, { skip: isPublic });

  useEffect(() => {
    const cookieLang = readLangCookie();
    if (cookieLang) dispatch(setLang(cookieLang));
  }, [dispatch]);

  useEffect(() => {
    const profile = data?.profile;
    if (!profile) return;
    // On a public page an explicit cookie choice wins, so the header toggle works without
    // touching the backend. Everywhere else the profile decides.
    if (isPublic) return;
    if (profile.language !== store.getState().lang.lang) {
      dispatch(setLang(profile.language));
      writeLangCookie(profile.language);
    }
  }, [data, dispatch, isPublic]);

  return null;
}

export function Providers({ children }: { children: ReactNode }) {
  return (
    <Provider store={store}>
      <LangSync />
      {children}
    </Provider>
  );
}
