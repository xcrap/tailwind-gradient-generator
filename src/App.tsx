import { Toaster } from "sonner";
import { ErrorScreen } from "./components/studio/ErrorScreen";
import { usePhone } from "./components/studio/usePhone";
import Index from "./pages/Index";

const App = () => {
	// On a phone the controls are at the bottom, so messages arrive on top.
	const phone = usePhone();
	return (
		<>
			<ErrorScreen>
				<Index />
			</ErrorScreen>
			<Toaster
				theme="dark"
				position={phone ? "top-center" : "bottom-center"}
				offset={88}
				mobileOffset={phone ? 62 : 88}
				closeButton
				toastOptions={{ className: "gp-toast" }}
			/>
		</>
	);
};

export default App;
