package so.tita.controller;

import jakarta.servlet.http.HttpServletRequest;
import org.springframework.boot.web.servlet.error.ErrorController;
import org.springframework.stereotype.Controller;
import org.springframework.web.bind.annotation.RequestMapping;

/**
 * Serves index.html for unmatched non-API routes,
 * enabling Vue Router HTML5 History mode.
 */
@Controller
public class SpaController implements ErrorController {

    @RequestMapping("/")
    public String index() {
        return "forward:/index.html";
    }

    @RequestMapping("${server.error.path:${error.path:/error}}")
    public String handleError(HttpServletRequest request) {
        var status = request.getAttribute("jakarta.servlet.error.status_code");
        if (status != null && Integer.parseInt(status.toString()) == 404) {
            String path = (String) request.getAttribute("jakarta.servlet.error.request_uri");
            // Only fallback for non-API paths
            if (path != null && !path.startsWith("/api") && !path.startsWith("/actuator")) {
                return "forward:/index.html";
            }
        }
        return null; // let default error handling take over for real errors
    }
}
