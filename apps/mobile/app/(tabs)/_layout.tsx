import { Ionicons } from '@expo/vector-icons';
import { Tabs } from 'expo-router';
import { colors, shadow, type IconName } from '@mealmate/ui';

const icon =
  (name: IconName, activeName: IconName) =>
  ({ focused, size }: { focused: boolean; size: number }) => (
    <Ionicons name={focused ? activeName : name} size={size} color={focused ? colors.brand : colors.muted} />
  );

export default function TabLayout() {
  return (
    <Tabs
      // Back returns to the tab you came from (e.g. Account), not always to the first tab.
      backBehavior="history"
      screenOptions={{
        tabBarActiveTintColor: colors.brand,
        tabBarInactiveTintColor: colors.muted,
        tabBarLabelStyle: { fontSize: 11, fontWeight: '700' },
        tabBarStyle: { backgroundColor: colors.card, borderTopWidth: 0, ...shadow },
        headerStyle: { backgroundColor: colors.bg },
        headerShadowVisible: false,
        headerTitleStyle: { fontSize: 18, fontWeight: '800', color: colors.text },
        sceneStyle: { backgroundColor: colors.bg },
        animation: 'shift',
      }}>
      <Tabs.Screen
        name="index"
        options={{ title: 'Tiffins', headerTitle: 'MealMate', tabBarIcon: icon('restaurant-outline', 'restaurant') }}
      />
      <Tabs.Screen
        name="subscriptions"
        options={{ title: 'Meal Plans', headerTitle: 'Meal plans', tabBarIcon: icon('calendar-outline', 'calendar') }}
      />
      <Tabs.Screen
        name="orders"
        options={{ title: 'Orders', headerTitle: 'My orders', tabBarIcon: icon('receipt-outline', 'receipt') }}
      />
      <Tabs.Screen
        name="profile"
        options={{ title: 'Account', headerTitle: 'My account', tabBarIcon: icon('person-outline', 'person') }}
      />
      <Tabs.Screen name="two" options={{ href: null }} />
    </Tabs>
  );
}
