import { supabase } from './supabaseClient';
import { UserProfile } from '../types';

export const mapDbToUserProfile = (data: any, emailFallback?: string, nameFallback?: string): UserProfile => {
  return {
    displayName: data?.display_name || nameFallback || 'Traveler',
    email: data?.email || emailFallback || '',
    phone: data?.phone || '',
    photoURL: data?.photo_url || '',
    country: data?.country || '',
    currency: data?.currency || 'INR',
    language: data?.language || 'English',
    age: data?.age ? String(data.age) : '',
    gender: data?.gender || '',
    bio: data?.bio || '',
  };
};

export const mapUserProfileToDb = (profile: UserProfile) => {
  return {
    display_name: profile.displayName || '',
    email: profile.email || '',
    phone: profile.phone || '',
    photo_url: profile.photoURL || '',
    country: profile.country || '',
    currency: profile.currency || 'INR',
    language: profile.language || 'English',
    age: profile.age !== undefined && profile.age !== null ? String(profile.age) : '',
    gender: profile.gender || '',
    bio: profile.bio || '',
    updated_at: new Date().toISOString(),
  };
};

export const ensureUserProfile = async (
  userId: string,
  emailFallback?: string,
  nameFallback?: string
): Promise<UserProfile | null> => {
  try {
    const { data, error } = await supabase
      .from('profiles')
      .upsert(
        {
          id: userId,
          email: emailFallback || '',
          display_name: nameFallback || '',
          currency: 'INR',
          language: 'English',
          updated_at: new Date().toISOString(),
        },
        { onConflict: 'id' }
      )
      .select()
      .maybeSingle();

    if (error) {
      console.error('[profileService] Error creating profile row:', error);
      return null;
    }

    return data ? mapDbToUserProfile(data, emailFallback, nameFallback) : null;
  } catch (err) {
    console.error('[profileService] Unexpected error creating profile row:', err);
    return null;
  }
};

export const getCurrentProfile = async (
  userId: string,
  emailFallback?: string,
  nameFallback?: string
): Promise<UserProfile | null> => {
  try {
    const { data, error } = await supabase
      .from('profiles')
      .select('*')
      .eq('id', userId)
      .maybeSingle();

    if (error) {
      console.error('[profileService] Error fetching profile:', error);
      return null;
    }

    // Auto-create the missing profile row in public.profiles if the user is authenticated
    // (covers cases where the DB trigger wasn't applied or ran before the user signed up)
    if (!data) {
      return await ensureUserProfile(userId, emailFallback, nameFallback);
    }

    return mapDbToUserProfile(data, emailFallback, nameFallback);
  } catch (err) {
    console.error('[profileService] Unexpected error fetching profile:', err);
    return null;
  }
};

export const updateCurrentProfile = async (
  userId: string,
  profile: UserProfile
): Promise<{ success: boolean; data?: UserProfile; error?: string }> => {
  try {
    const updateData = mapUserProfileToDb(profile);

    // Use upsert so saving always creates the row if missing instead of silently affecting 0 rows
    const { data, error } = await supabase
      .from('profiles')
      .upsert(
        {
          id: userId,
          ...updateData,
        },
        { onConflict: 'id' }
      )
      .select()
      .maybeSingle();

    if (error || !data) {
      console.error('[profileService] Error saving profile:', error);
      return { success: false, error: 'Unable to save your profile. Please try again.' };
    }

    return { success: true, data: mapDbToUserProfile(data, profile.email, profile.displayName) };
  } catch (err: any) {
    console.error('[profileService] Unexpected error updating profile:', err);
    return { success: false, error: 'Unable to save your profile. Please try again.' };
  }
};
