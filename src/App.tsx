import { Toaster } from "sonner";
import { ErrorScreen } from "./components/studio/ErrorScreen";
import Index from "./pages/Index";

const App = () => (
	<>
		<ErrorScreen>
			<Index />
		</ErrorScreen>
		<Toaster
			theme="dark"
			position="bottom-center"
			offset={88}
			mobileOffset={88}
			closeButton
			toastOptions={{ className: "gp-toast" }}
		/>
	</>
);

export default App;
