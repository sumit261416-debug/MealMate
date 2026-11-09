import Ionicons from '@expo/vector-icons/Ionicons';
import { Link, Tabs } from 'expo-router';
import { colors, shadow, type IconName } from '@mealmate/ui';

const icon =
  (name: IconName, activeName: IconName) =>
  ({ focused, size }: { focused: boolean; size: number }) => (
    <Ionicons name={focused ? activeName : name} size={size} color={focused ? colors.brand : colors.muted} />
  );

export default function TabsLayout() {
  return (
    <Tabs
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
      }}
    >
      <Tabs.Screen name="index" options={{ title: 'Kitchen', tabBarIcon: icon('flame-outline', 'flame') }} />
      <Tabs.Screen name="orders" options={{ title: 'Orders', tabBarIcon: icon('receipt-outline', 'receipt') }} />
      <Tabs.Screen
        name="menu"
        options={{
          title: 'Menu',
          tabBarIcon: icon('restaurant-outline', 'restaurant'),
          headerRight: () => (
            <Link href="/add-item" style={{ marginRight: 16 }}>
              <Ionicons name="add-circle" size={30} color={colors.brand} />
            </Link>
          ),
        }}
      />
      <Tabs.Screen name="payouts" options={{ title: 'Payouts', tabBarIcon: icon('wallet-outline', 'wallet') }} />
      <Tabs.Screen name="profile" options={{ title: 'Profile', tabBarIcon: icon('person-outline', 'person') }} />
    </Tabs>
  );
}
