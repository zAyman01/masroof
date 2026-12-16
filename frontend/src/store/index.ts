import { configureStore } from "@reduxjs/toolkit";
import { setupListeners } from "@reduxjs/toolkit/query";
import { createSlice, type PayloadAction } from "@reduxjs/toolkit";
import { useDispatch, useSelector, type TypedUseSelectorHook } from "react-redux";
import type { Lang } from "@/lib/i18n";
import { apiSlice } from "./api";

/**
 * The interface language. It starts from the `masroof-lang` cookie so the first paint matches the
 * user's choice, and is corrected to the signed-in user's profile language once the profile
 * arrives.
 */
export type LangState = { lang: Lang };

const langSlice = createSlice({
  name: "lang",
  initialState: { lang: "ar" } as LangState,
  reducers: {
    setLang(state, action: PayloadAction<Lang>) {
      state.lang = action.payload;
    },
  },
});

export const { setLang } = langSlice.actions;

export function makeStore() {
  const store = configureStore({
    reducer: {
      [apiSlice.reducerPath]: apiSlice.reducer,
      lang: langSlice.reducer,
    },
    middleware: (getDefault) => getDefault().concat(apiSlice.middleware),
  });
  setupListeners(store.dispatch);
  return store;
}

/** One store for the browser. The provider creates it lazily so the server never shares state. */
export const store = makeStore();

export type RootState = ReturnType<typeof store.getState>;
export type AppDispatch = typeof store.dispatch;

export const useAppDispatch = () => useDispatch<AppDispatch>();
export const useAppSelector: TypedUseSelectorHook<RootState> = useSelector;
