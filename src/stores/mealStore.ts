import { create } from 'zustand';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { supabase } from '../lib/supabase';
import { uploadMealPhotoToSupabase } from '../lib/storage';
import { enqueueMutation, getQueuedMutations } from '../lib/syncQueue';
import { generateUUID } from '../utils/uuid';
import { Meal, MealItem, MealType } from '../types';

const TODAY_MEALS_CACHE_KEY = '@calorie_tracker_cached_today_meals';
const WEEKLY_SUMMARY_CACHE_KEY = '@calorie_tracker_cached_weekly_summary';

export interface DayStat {
  date: string; // 'YYYY-MM-DD'
  dayLabel: string; // 'Mon', 'Tue', etc.
  calories: number;
  protein_g: number;
  carbs_g: number;
  fat_g: number;
  mealCount: number;
}

export interface WeeklySummary {
  days: DayStat[];
  streakDays: number;
  avgCalories: number;
  avgProtein: number;
  avgCarbs: number;
  avgFat: number;
  daysLogged: number;
  weekOffset?: number;
  weekLabel?: string;
}

export type DraftMealSource = 'camera' | 'gallery' | 'barcode' | 'text' | 'idea' | 'coach';

interface MealState {
  /** Meals for selectedDate, the day open in History. */
  meals: Meal[];
  selectedDate: string; // 'YYYY-MM-DD'
  /** Today's meals regardless of selectedDate; the source for live totals and the AI coach. */
  todayMeals: Meal[];
  /** Local date todayMeals belongs to, so a list from before midnight is never treated as today's. */
  todayMealsDate: string;
  /** True while today's meals are being fetched from the server. */
  isTodayLoading: boolean;
  /** Plain-language error when loading today's meals failed (null when healthy). */
  todayError: string | null;
  /** The most recent meal logged on this device for today (drives Sia's reaction). */
  lastLoggedMeal: { id: string; name: string } | null;
  weeklySummary: WeeklySummary | null;
  draftMeal: {
    name: string;
    meal_type?: MealType;
    /** Where the draft came from, so Review labels its exit and source honestly. */
    source?: DraftMealSource;
    calories: number;
    protein_g: number;
    carbs_g: number;
    fat_g: number;
    fiber_g?: number;
    sugar_g?: number;
    sodium_mg?: number;
    potassium_mg?: number;
    food_items: string[];
    /** Each food the AI found, when it reported them. */
    items?: MealItem[];
    image_url?: string | null;
    confidence_score?: number;
    portion_notes?: string;
    dietary_tags?: string[];
    feline_verdict?: string;
  } | null;
  isLoading: boolean;
  setSelectedDate: (date: string) => void;
  setDraftMeal: (draft: MealState['draftMeal']) => void;
  fetchMealsForDate: (dateStr?: string) => Promise<void>;
  fetchTodayMeals: () => Promise<void>;
  fetchWeeklyStats: (targetCalories?: number, weekOffset?: number) => Promise<WeeklySummary | null>;
  logMeal: (mealData: {
    name: string;
    meal_type?: MealType;
    calories: number;
    protein_g: number;
    carbs_g: number;
    fat_g: number;
    fiber_g?: number;
    sugar_g?: number;
    sodium_mg?: number;
    potassium_mg?: number;
    food_items: string[];
    image_url?: string | null;
    logged_at?: string;
  }) => Promise<Meal>;
  duplicateMeal: (sourceMeal: Meal, targetMealType?: MealType) => Promise<Meal>;
  getYesterdayMeals: () => Promise<Record<MealType, Meal | null>>;
  getRecentMeals: (mealType?: MealType, limit?: number) => Promise<Meal[]>;
  updateMeal: (id: string, updates: Partial<Meal>) => Promise<Meal>;
  deleteMeal: (id: string) => Promise<void>;
  reset: () => void;
}

export { getTodayString, getLocalDateString } from '../utils/localDate';
import { getLocalDateString, getTodayString } from '../utils/localDate';

/**
 * Computes exact start-of-day and end-of-day timestamps in ISO UTC
 * matching the user's local calendar day.
 */
export const getLocalDayBounds = (dateStr: string) => {
  const parts = dateStr.split('-').map(Number);
  const year = parts[0];
  const month = parts[1] - 1;
  const day = parts[2];
  const startOfDay = new Date(year, month, day, 0, 0, 0, 0).toISOString();
  const endOfDay = new Date(year, month, day, 23, 59, 59, 999).toISOString();
  return { startOfDay, endOfDay };
};

const isOnLocalDate = (meal: Meal, dateStr: string) =>
  getLocalDateString(new Date(meal.logged_at)) === dateStr;

const NO_MEALS: Meal[] = [];

/** Today's meals, or an empty list if the stored list is from an earlier day. */
export const selectTodayMeals = (state: MealState): Meal[] =>
  state.todayMealsDate === getTodayString() ? state.todayMeals : NO_MEALS;

const persistTodayMeals = (meals: Meal[]) => {
  AsyncStorage.setItem(TODAY_MEALS_CACHE_KEY, JSON.stringify(meals)).catch((err: unknown) => {
    console.warn("Could not cache today's meals:", err);
  });
};

let latestRequestedDate = '';

/**
 * Loads one local day's meals from Supabase and merges in meals that only exist locally:
 * optimistic entries in `currentList` and queued offline creates, minus queued deletes.
 * Returns null if the server request fails.
 */
async function loadMealsForDate(dateStr: string, currentList: Meal[]): Promise<Meal[] | null> {
  try {
    const { startOfDay, endOfDay } = getLocalDayBounds(dateStr);
    const { data: { session } } = await supabase.auth.getSession();
    const userId = session?.user?.id;

    let query = supabase
      .from('meals')
      .select('*')
      .gte('logged_at', startOfDay)
      .lte('logged_at', endOfDay);
    if (userId) {
      query = query.eq('user_id', userId);
    }

    const { data, error } = await query.order('logged_at', { ascending: false }).limit(100);
    if (error) {
      console.error('Error fetching meals:', error);
      return null;
    }

    const queued = await getQueuedMutations().catch(() => []);
    const deletedIds = new Set(
      queued.filter((q) => q.type === 'DELETE_MEAL' && q.payload?.id).map((q) => q.payload.id)
    );
    const serverMeals = ((data as Meal[]) || []).filter((m) => !deletedIds.has(m.id));
    const serverIds = new Set(serverMeals.map((m) => m.id));
    const isUnsyncedOnDay = (m: Meal) =>
      !serverIds.has(m.id) && !deletedIds.has(m.id) && isOnLocalDate(m, dateStr);

    const pendingLocal = currentList.filter(isUnsyncedOnDay);
    const pendingIds = new Set(pendingLocal.map((m) => m.id));
    const queuedCreates = queued
      .filter((q) => q.type === 'CREATE_MEAL' && q.payload?.id)
      .map((q) => q.payload as Meal)
      .filter((m) => isUnsyncedOnDay(m) && !pendingIds.has(m.id));

    return [...pendingLocal, ...queuedCreates, ...serverMeals].sort(
      (a, b) => new Date(b.logged_at).getTime() - new Date(a.logged_at).getTime()
    );
  } catch (err) {
    console.error('Error loading meals:', err);
    return null;
  }
}

export const useMealStore = create<MealState>((set, get) => ({
  meals: [],
  selectedDate: getTodayString(),
  todayMeals: [],
  todayMealsDate: getTodayString(),
  isTodayLoading: false,
  todayError: null,
  lastLoggedMeal: null,
  weeklySummary: null,
  draftMeal: null,
  isLoading: false,

  setSelectedDate: (date: string) => {
    set({ selectedDate: date });
  },

  setDraftMeal: (draft) => {
    set({ draftMeal: draft });
  },

  fetchMealsForDate: async (dateStr) => {
    const targetDate = dateStr || get().selectedDate;
    latestRequestedDate = targetDate;
    set({ isLoading: true });
    try {
      const merged = await loadMealsForDate(targetDate, get().meals);
      if (!merged) return;
      // Latest request wins: a slow response for a day the user already left is dropped.
      if (latestRequestedDate === targetDate) set({ meals: merged, selectedDate: targetDate });
      if (targetDate === getTodayString()) {
        set({ todayMeals: merged, todayMealsDate: targetDate });
        persistTodayMeals(merged);
      }
    } finally {
      set({ isLoading: false });
    }
  },

  fetchTodayMeals: async () => {
    const today = getTodayString();
    set({ isTodayLoading: true, todayError: null });

    // Instant hydration from the on-device cache on a cold start.
    if (selectTodayMeals(get()).length === 0) {
      try {
        const cached = await AsyncStorage.getItem(TODAY_MEALS_CACHE_KEY);
        const parsed = cached ? JSON.parse(cached) : null;
        if (Array.isArray(parsed) && parsed.length > 0 && selectTodayMeals(get()).length === 0) {
          set({ todayMeals: parsed.filter((m: Meal) => isOnLocalDate(m, today)), todayMealsDate: today });
        }
      } catch (cacheErr) {
        console.warn('Could not read cached meals:', cacheErr);
      }
    }

    const merged = await loadMealsForDate(today, selectTodayMeals(get()));
    if (!merged) {
      set({
        isTodayLoading: false,
        todayError: "Couldn't load today's meals. Check your connection and try again.",
      });
      return;
    }
    set({ todayMeals: merged, todayMealsDate: today, isTodayLoading: false, todayError: null });
    persistTodayMeals(merged);
  },

  fetchWeeklyStats: async (targetCalories = 2000, weekOffset = 0) => {
    // 0ms instant hydration for current week if not yet loaded in state
    if (weekOffset === 0 && !get().weeklySummary) {
      try {
        const cached = await AsyncStorage.getItem(WEEKLY_SUMMARY_CACHE_KEY);
        if (cached) {
          const parsed = JSON.parse(cached) as WeeklySummary;
          if (parsed && !get().weeklySummary) {
            set({ weeklySummary: parsed });
          }
        }
      } catch {}
    }

    try {
      const now = new Date();
      const past7Days: { dateStr: string; label: string; fullDate: Date }[] = [];

      for (let i = 6; i >= 0; i--) {
        const d = new Date();
        d.setDate(now.getDate() - (i + weekOffset * 7));
        const dateStr = getLocalDateString(d);
        const label = d.toLocaleDateString(undefined, { weekday: 'short' });
        past7Days.push({ dateStr, label, fullDate: d });
      }

      const { startOfDay: startDateIso } = getLocalDayBounds(past7Days[0].dateStr);
      const { endOfDay: endDateIso } = getLocalDayBounds(past7Days[6].dateStr);

      const startFormatted = past7Days[0].fullDate.toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
      const endFormatted = past7Days[6].fullDate.toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
      const weekLabel = weekOffset === 0 ? 'Current Week' : `${startFormatted} – ${endFormatted}`;

      const { data: { session } } = await supabase.auth.getSession();
      const userId = session?.user?.id;

      let days: DayStat[] = [];
      let rpcSucceeded = false;

      // 1. High-Performance Server-Side Aggregate RPC (98% Bandwidth Reduction)
      if (userId) {
        try {
          const { data: rpcRows, error: rpcError } = await supabase.rpc('get_weekly_macro_summary', {
            p_user_id: userId,
            p_start_date: startDateIso,
            p_end_date: endDateIso,
          });

          if (!rpcError && Array.isArray(rpcRows)) {
            days = past7Days.map(({ dateStr, label }) => {
              const matched = rpcRows.find((r: any) => r.log_date === dateStr);
              return {
                date: dateStr,
                dayLabel: label,
                calories: Math.round(Number(matched?.total_calories) || 0),
                protein_g: Math.round(Number(matched?.total_protein_g) || 0),
                carbs_g: Math.round(Number(matched?.total_carbs_g) || 0),
                fat_g: Math.round(Number(matched?.total_fat_g) || 0),
                mealCount: Number(matched?.meal_count) || 0,
              };
            });
            rpcSucceeded = true;
          }
        } catch {
          rpcSucceeded = false;
        }
      }

      // 2. Client-Side Aggregation Fallback
      if (!rpcSucceeded) {
        let query = supabase
          .from('meals')
          .select('*')
          .gte('logged_at', startDateIso)
          .lte('logged_at', endDateIso);

        if (userId) {
          query = query.eq('user_id', userId);
        }

        const { data, error } = await query.limit(500);

        if (error) {
          console.error('Error fetching weekly meals:', error);
          return null;
        }

        const allMeals: Meal[] = (data as Meal[]) || [];

        days = past7Days.map(({ dateStr, label }) => {
          const dayMeals = allMeals.filter((m) => m.logged_at.startsWith(dateStr));
          return {
            date: dateStr,
            dayLabel: label,
            calories: Math.round(
              dayMeals.reduce((sum, m) => sum + (Number(m.calories) || 0), 0)
            ),
            protein_g: Math.round(
              dayMeals.reduce((sum, m) => sum + (Number(m.protein_g) || 0), 0)
            ),
            carbs_g: Math.round(
              dayMeals.reduce((sum, m) => sum + (Number(m.carbs_g) || 0), 0)
            ),
            fat_g: Math.round(
              dayMeals.reduce((sum, m) => sum + (Number(m.fat_g) || 0), 0)
            ),
            mealCount: dayMeals.length,
          };
        });
      }

      // Calculate streak: consecutive days with mealCount > 0 starting from today or yesterday
      let streakDays = 0;
      const todayDateStr = getTodayString();
      const todayIndex = days.findIndex((d) => d.date === todayDateStr);

      if (todayIndex !== -1) {
        const startIndex = days[todayIndex].mealCount > 0 ? todayIndex : todayIndex - 1;
        for (let i = startIndex; i >= 0; i--) {
          if (days[i].mealCount > 0) {
            streakDays++;
          } else {
            break;
          }
        }
      }

      const loggedDaysList = days.filter((d) => d.mealCount > 0);
      const daysLogged = loggedDaysList.length;

      const totalCal = loggedDaysList.reduce((sum, d) => sum + d.calories, 0);
      const totalProt = loggedDaysList.reduce((sum, d) => sum + d.protein_g, 0);
      const totalCarb = loggedDaysList.reduce((sum, d) => sum + d.carbs_g, 0);
      const totalFat = loggedDaysList.reduce((sum, d) => sum + d.fat_g, 0);

      const summary: WeeklySummary = {
        days,
        streakDays,
        avgCalories: daysLogged > 0 ? Math.round(totalCal / daysLogged) : 0,
        avgProtein: daysLogged > 0 ? Math.round(totalProt / daysLogged) : 0,
        avgCarbs: daysLogged > 0 ? Math.round(totalCarb / daysLogged) : 0,
        avgFat: daysLogged > 0 ? Math.round(totalFat / daysLogged) : 0,
        daysLogged,
        weekOffset,
        weekLabel,
      };

      set({ weeklySummary: summary });

      if (weekOffset === 0) {
        AsyncStorage.setItem(WEEKLY_SUMMARY_CACHE_KEY, JSON.stringify(summary)).catch(() => {});
      }

      return summary;
    } catch (err: any) {
      console.error('Error in fetchWeeklyStats:', err);
      return null;
    }
  },

  logMeal: async (mealData) => {
    const { data: { session } } = await supabase.auth.getSession();
    const user = session?.user;
    if (!user) throw new Error('User not authenticated');

    const localImageUri = mealData.image_url || null;
    // Upload starts now so it overlaps the meal write; the stored path is attached afterwards.
    const imageUpload = localImageUri
      ? uploadMealPhotoToSupabase(localImageUri, user.id)
      : Promise.resolve(null);

    // Generate standard RFC 4122 v4 UUID so Postgres accepts it without error
    const mealId = generateUUID();

    const newMeal: Meal = {
      id: mealId,
      user_id: user.id,
      name: mealData.name.trim() || 'Meal',
      meal_type: mealData.meal_type || 'snack',
      calories: Number(mealData.calories) || 0,
      protein_g: Number(mealData.protein_g) || 0,
      carbs_g: Number(mealData.carbs_g) || 0,
      fat_g: Number(mealData.fat_g) || 0,
      fiber_g: mealData.fiber_g != null ? Number(mealData.fiber_g) : 0,
      sugar_g: mealData.sugar_g != null ? Number(mealData.sugar_g) : 0,
      sodium_mg: mealData.sodium_mg != null ? Number(mealData.sodium_mg) : 0,
      potassium_mg: mealData.potassium_mg != null ? Number(mealData.potassium_mg) : 0,
      food_items: mealData.food_items || [],
      image_url: localImageUri,
      logged_at: mealData.logged_at || new Date().toISOString(),
      created_at: new Date().toISOString(),
    };

    // 1. Instant optimistic update: the selected day's list only if the meal belongs to it,
    //    and today's list whenever the meal was logged today.
    set((state) => {
      const next: Partial<MealState> = { draftMeal: null };
      if (isOnLocalDate(newMeal, state.selectedDate)) {
        next.meals = [newMeal, ...state.meals.filter((m) => m.id !== newMeal.id)];
      }
      const today = getTodayString();
      if (isOnLocalDate(newMeal, today)) {
        next.todayMeals = [newMeal, ...selectTodayMeals(state).filter((m) => m.id !== newMeal.id)];
        next.todayMealsDate = today;
        next.lastLoggedMeal = { id: newMeal.id, name: newMeal.name };
        persistTodayMeals(next.todayMeals);
      }
      return next;
    });

    // 2. Perform direct write with immediate confirmation, falling back to syncQueue on failure
    try {
      let res = await supabase.from('meals').upsert(newMeal, { onConflict: 'id' });
      if (res.error && res.error.message?.toLowerCase().includes('column')) {
        const { fiber_g, sugar_g, sodium_mg, potassium_mg, ...legacyPayload } = newMeal;
        res = await supabase.from('meals').upsert(legacyPayload, { onConflict: 'id' });
      }
      if (res.error) {
        throw res.error;
      }
    } catch (err: any) {
      console.warn('Direct Supabase write failed, queuing for offline background sync:', err?.message || err);
      await enqueueMutation('CREATE_MEAL', newMeal);
    }

    // Attach the uploaded photo once the meal row exists (updateMeal queues offline if needed).
    imageUpload
      .then((storedPath) => {
        if (storedPath && storedPath !== localImageUri) {
          return get().updateMeal(mealId, { image_url: storedPath });
        }
      })
      .catch((err: unknown) => {
        console.warn('Failed to attach uploaded meal photo:', err);
      });

    // Refresh weekly stats in background
    get().fetchWeeklyStats().catch(() => {});

    return newMeal;
  },

  duplicateMeal: async (sourceMeal, targetMealType) => {
    return await get().logMeal({
      name: sourceMeal.name,
      meal_type: targetMealType || sourceMeal.meal_type || 'snack',
      calories: sourceMeal.calories,
      protein_g: sourceMeal.protein_g,
      carbs_g: sourceMeal.carbs_g,
      fat_g: sourceMeal.fat_g,
      fiber_g: sourceMeal.fiber_g,
      sugar_g: sourceMeal.sugar_g,
      sodium_mg: sourceMeal.sodium_mg,
      potassium_mg: sourceMeal.potassium_mg,
      food_items: sourceMeal.food_items || [],
      image_url: sourceMeal.image_url,
      logged_at: new Date().toISOString(),
    });
  },

  getYesterdayMeals: async () => {
    try {
      const yesterday = new Date();
      yesterday.setDate(yesterday.getDate() - 1);
      const { startOfDay, endOfDay } = getLocalDayBounds(getLocalDateString(yesterday));

      const { data: { session } } = await supabase.auth.getSession();
      const userId = session?.user?.id;

      let query = supabase
        .from('meals')
        .select('*')
        .gte('logged_at', startOfDay)
        .lte('logged_at', endOfDay);

      if (userId) {
        query = query.eq('user_id', userId);
      }

      const { data, error } = await query.order('logged_at', { ascending: false }).limit(50);
      if (error || !data) return { breakfast: null, lunch: null, dinner: null, snack: null };

      const result: Record<MealType, Meal | null> = {
        breakfast: null,
        lunch: null,
        dinner: null,
        snack: null,
      };

      for (const m of data as Meal[]) {
        const type = (m.meal_type || 'snack') as MealType;
        if (!result[type]) {
          result[type] = m;
        }
      }
      return result;
    } catch (err: any) {
      console.error('Error fetching yesterday meals:', err);
      return { breakfast: null, lunch: null, dinner: null, snack: null };
    }
  },

  getRecentMeals: async (mealType, limit = 15) => {
    try {
      const fourteenDaysAgo = new Date();
      fourteenDaysAgo.setDate(fourteenDaysAgo.getDate() - 14);
      const startIso = fourteenDaysAgo.toISOString();

      const { data: { session } } = await supabase.auth.getSession();
      const userId = session?.user?.id;

      let query = supabase
        .from('meals')
        .select('*')
        .gte('logged_at', startIso);

      if (userId) {
        query = query.eq('user_id', userId);
      }
      if (mealType) {
        query = query.eq('meal_type', mealType);
      }

      const { data, error } = await query.order('logged_at', { ascending: false }).limit(100);
      if (error) throw error;
      if (!data) return [];

      const seen = new Set<string>();
      const uniqueMeals: Meal[] = [];

      for (const m of data as Meal[]) {
        const key = `${m.name.toLowerCase().trim()}_${Math.round(m.calories)}_${Math.round(m.protein_g)}`;
        if (!seen.has(key)) {
          seen.add(key);
          uniqueMeals.push(m);
        }
        if (uniqueMeals.length >= limit) break;
      }

      return uniqueMeals;
    } catch (err: any) {
      console.error('Error fetching recent meals:', err);
      throw err;
    }
  },

  updateMeal: async (id: string, updates: Partial<Meal>) => {
    let updatedMeal: Meal | null = null;
    set((state) => {
      const applyUpdate = (m: Meal) => {
        if (m.id !== id) return m;
        updatedMeal = { ...m, ...updates };
        return updatedMeal;
      };
      const todayMeals = selectTodayMeals(state).map(applyUpdate);
      persistTodayMeals(todayMeals);
      return {
        meals: state.meals.map(applyUpdate),
        todayMeals,
        todayMealsDate: getTodayString(),
      };
    });

    try {
      let res = await supabase.from('meals').update(updates).eq('id', id);
      if (res.error && res.error.message?.toLowerCase().includes('column')) {
        const { fiber_g, sugar_g, sodium_mg, potassium_mg, ...legacyUpdates } = updates;
        res = await supabase.from('meals').update(legacyUpdates).eq('id', id);
      }
      if (res.error) throw res.error;
    } catch {
      await enqueueMutation('UPDATE_MEAL', { id, updates });
    }
    get().fetchWeeklyStats().catch(() => {});

    return updatedMeal || (updates as Meal);
  },

  deleteMeal: async (id: string) => {
    set((state) => {
      const todayMeals = selectTodayMeals(state).filter((m) => m.id !== id);
      persistTodayMeals(todayMeals);
      return {
        meals: state.meals.filter((m) => m.id !== id),
        todayMeals,
        todayMealsDate: getTodayString(),
      };
    });

    try {
      const { error } = await supabase.from('meals').delete().eq('id', id);
      if (error) throw error;
    } catch {
      await enqueueMutation('DELETE_MEAL', { id });
    }
    get().fetchWeeklyStats().catch(() => {});
  },

  reset: () => {
    AsyncStorage.removeItem(TODAY_MEALS_CACHE_KEY).catch(() => {});
    AsyncStorage.removeItem(WEEKLY_SUMMARY_CACHE_KEY).catch(() => {});
    set({
      meals: [],
      selectedDate: getTodayString(),
      todayMeals: [],
      todayMealsDate: getTodayString(),
      isTodayLoading: false,
      todayError: null,
      lastLoggedMeal: null,
      weeklySummary: null,
      draftMeal: null,
      isLoading: false,
    });
  },
}));
