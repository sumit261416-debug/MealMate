import { HeaderButton } from '@mealmate/ui';
import { router, useFocusEffect, useLocalSearchParams, useNavigation, type Href } from 'expo-router';
import { useCallback, useLayoutEffect } from 'react';
import { BackHandler, View } from 'react-native';

/** Param the Account screen adds when it opens another tab, so that tab can lead back to Account. */
export const FROM_ACCOUNT = { from: 'account' } as const;

/**
 * For a tab screen the Account screen links to (orders, meal plans). Opened from Account, it shows a back
 * button and the Android back gesture returns to Account. Opened from the tab bar, it behaves as a normal tab.
 */
export function useBackToAccount() {
  const { from } = useLocalSearchParams<{ from?: string }>();
  const navigation = useNavigation();
  const fromAccount = from === 'account';

  const goBack = useCallback(() => {
    navigation.setParams({ from: undefined } as never);
    router.navigate('/(tabs)/profile' as Href);
  }, [navigation]);

  useLayoutEffect(() => {
    navigation.setOptions({
      headerLeft: fromAccount
        ? () => (
            <View style={{ marginLeft: 16 }}>
              <HeaderButton icon="back" onPress={goBack} />
            </View>
          )
        : undefined,
    });
  }, [navigation, fromAccount, goBack]);

  useFocusEffect(
    useCallback(() => {
      if (!fromAccount) return;
      const back = BackHandler.addEventListener('hardwareBackPress', () => {
        goBack();
        return true;
      });
      return () => back.remove();
    }, [fromAccount, goBack]),
  );

  // Picked from the tab bar: a plain tab again. (Not on blur: opening an order from here must keep the way back.)
  useLayoutEffect(
    () =>
      (navigation as unknown as { addListener: (e: 'tabPress', cb: () => void) => () => void }).addListener(
        'tabPress',
        () => navigation.setParams({ from: undefined } as never),
      ),
    [navigation],
  );
}
