"use client";

import { useEffect, type ReactNode } from "react";
import { Provider } from "react-redux";
import { usePathname } from "next/navigation";
import { setLang, store, useAppDispatch } from "@/store";
import { useProfileQuery } from "@/store/api";
import { readLangCookie } from "@/lib/lang-client";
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
    // An explicit choice on this device wins; the profile only fills in when no cookie exists
    // (a fresh device), so switching language is never reverted by a profile refetch.
    const cookieLang = readLangCookie();
    if (cookieLang) {
      dispatch(setLang(cookieLang));
      return;
    }
    const profile = data?.profile;
    if (profile && !isPublic) dispatch(setLang(profile.language));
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
