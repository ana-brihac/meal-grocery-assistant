import { Navigate, Route, Routes } from 'react-router-dom'
import { AppShell } from './layout/AppShell'
import { GroceryListScreen } from './screens/GroceryListScreen'
import { MealPlanScreen } from './screens/MealPlanScreen'
import {
  InventoryScreen,
  NutritionScreen,
  RecipesScreen,
} from './screens/PlaceholderScreens'

export function App() {
  return (
    <Routes>
      <Route element={<AppShell />}>
        {/* The checklist is the landing screen: it is the one you open in a
            shop, one-handed, and it should not take a tap to reach. */}
        <Route index element={<Navigate to="/grocery" replace />} />
        <Route path="/grocery" element={<GroceryListScreen />} />
        <Route path="/plan" element={<MealPlanScreen />} />
        <Route path="/inventory" element={<InventoryScreen />} />
        <Route path="/nutrition" element={<NutritionScreen />} />
        <Route path="/recipes" element={<RecipesScreen />} />
        <Route path="*" element={<Navigate to="/grocery" replace />} />
      </Route>
    </Routes>
  )
}
